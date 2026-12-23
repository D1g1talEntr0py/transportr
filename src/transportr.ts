import { HttpError } from './http-error';
import { RequestOperation } from './request-operation';
import { ResponsePromise } from './response-promise';
import { EventBus } from './event-bus.js';
import { ResponseStatus } from './response-status';
import { SignalController } from './signal-controller.js';
import { isRequestBodyMethod, isRawBody, getCookieValue, isString, isArrayBuffer, isObject, objectMerge, serialize, unlessAborted } from './utils';
import { handleText, handleJson, handleReadableStream, lazyHandleHtml, lazyHandleXml, lazyHandleImage } from './response-handlers';
import { RequestCachingPolicy, RequestEvent, SignalErrors, XSRF_COOKIE_NAME, XSRF_HEADER_NAME, aborted, defaultContentTypeHeader, defaultOrigin, internalServerError, DefaultContentType, retryBackoffFactor, retryDelay, retryMethods, retryStatusCodes, timedOut } from './internal-constants.js';
import type * as ContentTypeResolver from './content-type-resolver.js';
import type * as StreamParsers from './stream.js';
import type { ProgressEventHandler } from './core.js';
import type {
	RequestBody,
	RequestBodyMethod,
	RequestOptions,
	RequestConfiguration,
	ResponseBody,
	RequestEventHandler,
	SearchParameters,
	EventRegistration,
	ResponseHandler,
	RequestHeaders,
	TypedResponse,
	DisposableResponse,
	DisposableAsyncIterable,
	Json,
	Entries,
	HookOptions,
	HttpErrorOptions,
	RetryConfiguration,
	PublishOptions,
	RetryOptions,
	RequestTiming,
	XsrfOptions,
	ServerSentEvent,
	RequestEventDataMap,
	TypedRequestEventHandler,
	BeforeRequestHook,
	AfterResponseHook,
	BeforeErrorHook,
	ContentType,
	BufferableRequestBody,
	Expand
} from './index.js';

declare function fetch<R = unknown>(input: RequestInfo | URL, requestOptions?: RequestOptions): Promise<TypedResponse<R>>;

/** A handler-set for the three lifecycle phases. Used to skip empty hook loops without allocating a transient array per phase. */
type HookCount = {
	beforeRequest: number,
	afterResponse: number,
	beforeError: number
};

/** Picks a stream parser from the lazily loaded stream module, bounded by the request's record limit. */
type StreamParserSelector<T> = (parsers: typeof StreamParsers, maxRecordBytes: number) => ResponseHandler<AsyncIterable<T>>;

/** Owns a resolved request configuration and the resources that manage its lifecycle. */
type RequestExecutionConfiguration = { signalController: SignalController, operation: RequestOperation, configuration: RequestConfiguration };

type ExecutedRequest = { execution: RequestExecutionConfiguration, response: Response };

/** Caller-supplied defaults applied to each request from a Transportr instance. */
type DefaultRequestOptions = RequestOptions;

/** Stored instance defaults after header and search-parameter inputs have been normalized. */
type DefaultRequestConfiguration = Expand<DefaultRequestOptions & { headers: Headers, searchParams: URLSearchParams }>;

/**
 * A single shared in-flight dedupe entry. `controller` drives the underlying producer fetch and is only
 * aborted when every consumer sharing this entry leaves (refCount reaches 0) before the producer settles — it is intentionally never
 * the same signal as any individual consumer's own (per-call) signal, so one consumer's cancellation never
 * settles or aborts another consumer's wait, while every consumer's cancellation still reaches the producer.
 */
type DedupeEntry = { promise: Promise<Response>, controller: AbortController, refCount: number, settled: boolean };

/** Maximum delay accepted by browser and Node timers without silent clamping. */
const maxTimerDelay = 2_147_483_647;

/**
 * Generates a record with property keys mapped to values of type K.
 * @template K The type of the values in the record.
 * @returns A new record with property keys mapped to values of type K.
 */
const generateRecord = <K = number>() => Object.create(null) as Record<PropertyKey, K>;

/**
 * A wrapper around the fetch API that makes it easier to make HTTP requests.
 * @author D1g1talEntr0py <jason.dimeo@gmail.com>
 */
export class Transportr {
	/** Pre-built Headers template for methods that strip Content-Type (GET/HEAD/OPTIONS/etc.). Cloned per request. Rebuilt by `configure()` when defaults change. */
	#noBodyHeadersTemplate: Headers;
	#ownedOperations = new Set<RequestOperation>();
	/** Incremented by instance `abortAll()` so deferred requests created before the call start already aborted. */
	#abortGeneration = 0;
	readonly #baseUrl: URL;
	readonly #origin: string;
	readonly #options: DefaultRequestConfiguration;
	readonly #eventBus = new EventBus();
	readonly #hooks: Required<HookOptions> = { beforeRequest: [], afterResponse: [], beforeError: [] };
	/** Aggregate count of hooks registered on this instance — zero phases are skipped without array allocation. */
	readonly #hookCount: HookCount = { beforeRequest: 0, afterResponse: 0, beforeError: 0 };
	/** Per-event subscription counts on this instance — used to skip publish() entirely when no listeners exist. */
	readonly #subCounts = generateRecord();
	static #globalEventBus = new EventBus();
	static #globalHooks: Required<HookOptions> = { beforeRequest: [], afterResponse: [], beforeError: [] };
	/** The Content-Type resolver (media type parsing, matching and caches), once loaded. */
	static #contentTypeResolver: typeof ContentTypeResolver | undefined;
	/** The pending Content-Type resolver load. A failed load is not cached. */
	static #contentTypeResolverLoad: Promise<typeof ContentTypeResolver> | undefined;
	/** The SSE/NDJSON parser module, loaded on the first stream request. A failed load is not cached. */
	static #streamParsers: Promise<typeof StreamParsers> | undefined;
	/** Aggregate count of registered global hooks — zero means we skip the entire global-hook loop. */
	static readonly #globalHookCount: HookCount = { beforeRequest: 0, afterResponse: 0, beforeError: 0 };
	/** Per-event subscription counts on the global subscribr — mirrors `subCounts` per instance. */
	static #globalSubCounts = generateRecord();
	static readonly #signalControllers = new Set<SignalController>();
	static readonly #operations = new Set<RequestOperation>();
	/** Incremented by static `abortAll()` so deferred requests created before the call start already aborted. */
	static #globalAbortGeneration = 0;
	/** Map of in-flight deduplicated requests keyed by method, URL, credentials mode, and effective headers. */
	static readonly #inflightRequests = new Map<string, DedupeEntry>();
	/**
	 * Headers that never affect response identity/authorization scope and are safe to exclude from the dedupe key.
	 * Every other header is included by default (fail closed) so an unrecognized identity-bearing header (custom
	 * auth/tenant headers, `cookie`, etc.) can never be silently ignored and cause cross-identity sharing.
	 */
	static readonly #dedupeIgnoredHeaderNames = new Set([ 'accept-encoding', 'connection', 'user-agent', 'date', 'content-length', 'te', 'keep-alive', 'upgrade', 'via', 'host' ]);
	/** Cached config for the common "no retry" case (retry === undefined) */
	static readonly #noRetryConfig: RetryConfiguration = { limit: 0, statusCodes: [], methods: [], delay: retryDelay, backoffFactor: retryBackoffFactor };
	static readonly #contentTypeHandlers: Entries<ContentType, ResponseHandler> = [
		[ DefaultContentType.TEXT, handleText ],
		[ DefaultContentType.JSON, handleJson ],
		[ DefaultContentType.BIN, handleReadableStream ],
		[ DefaultContentType.HTML, lazyHandleHtml ],
		[ DefaultContentType.XML, lazyHandleXml ],
		[ DefaultContentType.PNG, lazyHandleImage ]
	];

	/**
	 * Create a new Transportr instance with the provided location or origin and context path.
	 *
	 * @param url The URL for {@link fetch} requests.
	 * @param options The default {@link RequestOptions} for this instance.
	 */
	constructor(url: URL | string | DefaultRequestOptions = defaultOrigin, options: DefaultRequestOptions = {}) {
		if (isObject(url)) { [ url, options ] = [ defaultOrigin, url ] }

		this.#baseUrl = Transportr.#getBaseUrl(url);
		this.#origin = this.#baseUrl.origin;
		this.#options = Transportr.#createOptions(options, Transportr.#defaultRequestOptions);
		// Pre-build a Headers template for methods that drop Content-Type (GET/HEAD/OPTIONS/etc.).
		this.#noBodyHeadersTemplate = new Headers(this.#options.headers);
		this.#noBodyHeadersTemplate.delete('content-type');
	}

	/** Credentials Policy */
	static readonly CredentialsPolicy = {
		INCLUDE: 'include',
		OMIT: 'omit',
		SAME_ORIGIN: 'same-origin'
	} as const;

	/** Request Mode */
	static readonly RequestMode = {
		CORS: 'cors',
		NAVIGATE: 'navigate',
		NO_CORS: 'no-cors',
		SAME_ORIGIN: 'same-origin'
	} as const;

	/** Request Priority */
	static readonly RequestPriority = {
		HIGH: 'high',
		LOW: 'low',
		AUTO: 'auto'
	} as const;

	/** Redirect Policy */
	static readonly RedirectPolicy = {
		ERROR: 'error',
		FOLLOW: 'follow',
		MANUAL: 'manual'
	} as const;

	/** Referrer Policy */
	static readonly ReferrerPolicy = {
		NO_REFERRER: 'no-referrer',
		NO_REFERRER_WHEN_DOWNGRADE: 'no-referrer-when-downgrade',
		ORIGIN: 'origin',
		ORIGIN_WHEN_CROSS_ORIGIN: 'origin-when-cross-origin',
		SAME_ORIGIN: 'same-origin',
		STRICT_ORIGIN: 'strict-origin',
		STRICT_ORIGIN_WHEN_CROSS_ORIGIN: 'strict-origin-when-cross-origin',
		UNSAFE_URL: 'unsafe-url'
	} as const;

	/** Request Event */
	static readonly RequestEvent: typeof RequestEvent = RequestEvent;

	/** Default Request Options */
	static readonly #defaultRequestOptions = {
		body: undefined,
		cache: RequestCachingPolicy.NO_STORE,
		credentials: Transportr.CredentialsPolicy.SAME_ORIGIN,
		headers: new Headers({ 'content-type': defaultContentTypeHeader, accept: defaultContentTypeHeader }),
		searchParams: undefined,
		integrity: undefined,
		keepalive: undefined,
		method: 'GET',
		mode: Transportr.RequestMode.CORS,
		priority: Transportr.RequestPriority.AUTO,
		redirect: Transportr.RedirectPolicy.FOLLOW,
		referrer: 'about:client',
		referrerPolicy: Transportr.ReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
		signal: undefined,
		timeout: 30000,
		maxErrorBodyBytes: 64 * 1024,
		maxStreamRecordBytes: 1024 * 1024,
		global: true
	} satisfies DefaultRequestOptions;

	/**
	 * Returns a {@link EventRegistration} used for subscribing to global events with typed data.
	 *
	 * @param event The event to subscribe to.
	 * @param handler The event handler with typed data parameter.
	 * @param context The context to bind the handler to.
	 * @returns A new {@link EventRegistration} instance.
	 */
	static register<E extends keyof RequestEventDataMap>(event: E, handler: TypedRequestEventHandler<E>, context?: unknown): EventRegistration;

	/**
	 * @internal
	 * @param event The event to subscribe to.
	 * @param handler The event handler.
	 * @param context The context to bind the handler to.
	 * @returns A new {@link EventRegistration} instance.
	 */
	static register(event: RequestEvent, handler: RequestEventHandler, context?: unknown): EventRegistration {
		const registration = Transportr.#globalEventBus.register(event, handler, context);
		Transportr.#globalSubCounts[event] = (Transportr.#globalSubCounts[event] ?? 0) + 1;

		return registration;
	}

	/**
	 * Removes a {@link EventRegistration} from the global event handler.
	 *
	 * @param eventRegistration The {@link EventRegistration} to remove.
	 * @returns True if the {@link EventRegistration} was removed, false otherwise.
	 */
	static unregister(eventRegistration: EventRegistration): boolean {
		const removed = Transportr.#globalEventBus.unregister(eventRegistration);

		if (removed) {
			const event = eventRegistration.eventName;
			const next = (Transportr.#globalSubCounts[event] ?? 1) - 1;

			if (next <= 0) {
				delete Transportr.#globalSubCounts[event];
			} else {
				Transportr.#globalSubCounts[event] = next;
			}
		}

		return removed;
	}

	/**
	 * Aborts all active requests.
	 * This is useful for when the user navigates away from the current page.
	 * This will also clear the {@link Transportr#signalControllers} set.
	 */
	static abortAll(): void {
		Transportr.#globalAbortGeneration++;
		for (const operation of Transportr.#operations) { operation.abort() }
	}

	/** Aborts and releases all operations owned by this client instance. */
	abortAll(): void {
		this.#abortGeneration++;
		for (const operation of this.#ownedOperations) { operation.abort() }
	}

	/**
	 * Executes multiple requests concurrently and resolves when all complete.
	 * @param requests An array of promises or pending responses from Transportr request methods.
	 * @returns A promise resolving to an array of all results.
	 */
	static all<T extends readonly PromiseLike<unknown>[] | []>(requests: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
		return Promise.all(requests);
	}

	/**
	 * Races multiple requests concurrently. The first to settle wins; all others are aborted.
	 * Each factory receives an AbortSignal that the caller should pass to the request options.
	 * @template T The expected result type.
	 * @param requests An array of functions that accept an AbortSignal and return a promise.
	 * @returns A promise resolving to the first settled result.
	 * @example
	 * ```typescript
	 * const result = await Transportr.race([
	 *   (signal) => api.getJson('/primary', { signal }),
	 *   (signal) => api.getJson('/fallback', { signal })
	 * ]);
	 * ```
	 */
	static async race<T>(requests: ReadonlyArray<(signal: AbortSignal) => PromiseLike<T>>): Promise<T> {
		const controllers: AbortController[] = [];

		const promises = new Array<PromiseLike<T>>(requests.length);
		for (let i = 0, length = requests.length; i < length; i++) {
			const controller = new AbortController();
			controllers.push(controller);
			promises[i] = requests[i](controller.signal);
		}

		try {
			return await Promise.race(promises);
		} finally {
			for (const controller of controllers) { controller.abort() }
		}
	}

	/**
	 * Registers a custom content-type response handler.
	 * The handler will be matched against response content-type headers using MediaType matching.
	 * New handlers are prepended so they take priority over built-in handlers.
	 *
	 * @param contentType The content-type string to match (e.g. 'application/pdf', 'text', 'csv').
	 * @param handler The response handler function.
	 */
	static registerContentTypeHandler(contentType: ContentType, handler: ResponseHandler): void {
		// Prepend so custom handlers take priority over built-in ones
		Transportr.#contentTypeHandlers.unshift([ contentType, handler ]);
		// Invalidate the resolution cache so previously cached lookups can pick up the new handler.
		Transportr.#contentTypeResolver?.clearResolvedHandlers();
	}

	/**
	 * Removes a previously registered content-type response handler.
	 *
	 * @param contentType The content-type string to remove.
	 * @returns True if the handler was found and removed, false otherwise.
	 */
	static unregisterContentTypeHandler(contentType: ContentType): boolean {
		const index = Transportr.#contentTypeHandlers.findIndex(([ type ]) => type === contentType);
		if (index === -1) { return false }

		Transportr.#contentTypeHandlers.splice(index, 1);
		Transportr.#contentTypeResolver?.clearResolvedHandlers();

		return true;
	}

	/**
	 * Registers global lifecycle hooks that run on all requests from all instances.
	 * Global hooks execute before instance and per-request hooks.
	 *
	 * @param hooks The hooks to register globally.
	 */
	static addHooks(hooks: HookOptions): void {
		const { beforeRequest, afterResponse, beforeError } = hooks;

		if (beforeRequest) { Transportr.#globalHooks.beforeRequest.push(...beforeRequest); Transportr.#globalHookCount.beforeRequest += beforeRequest.length }

		if (afterResponse) { Transportr.#globalHooks.afterResponse.push(...afterResponse); Transportr.#globalHookCount.afterResponse += afterResponse.length }

		if (beforeError) { Transportr.#globalHooks.beforeError.push(...beforeError); Transportr.#globalHookCount.beforeError += beforeError.length }
	}

	/**
	 * Removes all global lifecycle hooks.
	 */
	static clearHooks(): void {
		Transportr.#globalHooks = { beforeRequest: [], afterResponse: [], beforeError: [] };
		Transportr.#globalHookCount.beforeRequest = 0;
		Transportr.#globalHookCount.afterResponse = 0;
		Transportr.#globalHookCount.beforeError = 0;
	}

	/**
	 * Tears down all global state: aborts in-flight requests, clears global event subscriptions,
	 * hooks, in-flight deduplication map, and media type cache (retaining built-in entries).
	 */
	static unregisterAll(): void {
		Transportr.abortAll();
		for (const entry of Transportr.#inflightRequests.values()) { entry.controller.abort(new DOMException('The operation was aborted.', 'AbortError')) }
		Transportr.#globalEventBus = new EventBus();
		Transportr.#globalSubCounts = generateRecord();
		Transportr.clearHooks();
		Transportr.#inflightRequests.clear();
	}

	/**
	 * It returns the base {@link URL} for the API.
	 *
	 * @returns The baseUrl property.
	 */
	get baseUrl(): URL {
		return this.#baseUrl;
	}

	/**
	 * Registers an event handler with a {@link Transportr} instance with typed data.
	 *
	 * @param event The name of the event to listen for.
	 * @param handler The function to call when the event is triggered.
	 * @param context The context to bind to the handler.
	 * @returns An object that can be used to remove the event handler.
	 */
	register<E extends keyof RequestEventDataMap>(event: E, handler: TypedRequestEventHandler<E>, context?: unknown): EventRegistration;

	/**
	 * @internal
	 * @param event The event to subscribe to.
	 * @param handler The event handler.
	 * @param context The context to bind the handler to.
	 * @returns An object that can be used to remove the event handler.
	 */
	register(event: RequestEvent, handler: RequestEventHandler, context?: unknown): EventRegistration {
		const registration = this.#eventBus.register(event, handler, context);
		this.#subCounts[event] = (this.#subCounts[event] ?? 0) + 1;
		return registration;
	}

	/**
	 * Unregisters an event handler from a {@link Transportr} instance.
	 *
	 * @param eventRegistration The event registration to remove.
	 * @returns True if the {@link EventRegistration} was removed, false otherwise.
	 */
	unregister(eventRegistration: EventRegistration): boolean {
		const removed = this.#eventBus.unregister(eventRegistration);
		if (removed) {
			const event = eventRegistration.eventName;
			const next = (this.#subCounts[event] ?? 1) - 1;
			if (next <= 0) { delete this.#subCounts[event] } else { this.#subCounts[event] = next }
		}
		return removed;
	}

	/**
	 * Registers instance-level lifecycle hooks that run on all requests from this instance.
	 * Instance hooks execute after global hooks but before per-request hooks.
	 *
	 * @param hooks The hooks to register on this instance.
	 * @returns This instance for method chaining.
	 */
	addHooks(hooks: HookOptions): this {
		const { beforeRequest, afterResponse, beforeError } = hooks;

		if (beforeRequest) { this.#hooks.beforeRequest.push(...beforeRequest); this.#hookCount.beforeRequest += beforeRequest.length }
		if (afterResponse) { this.#hooks.afterResponse.push(...afterResponse); this.#hookCount.afterResponse += afterResponse.length }
		if (beforeError) { this.#hooks.beforeError.push(...beforeError); this.#hookCount.beforeError += beforeError.length }

		return this;
	}

	/**
	 * Removes all instance-level lifecycle hooks.
	 * @returns This instance for method chaining.
	 */
	clearHooks(): this {
		this.#hooks.beforeRequest.length = 0;
		this.#hooks.afterResponse.length = 0;
		this.#hooks.beforeError.length = 0;
		this.#hookCount.beforeRequest = 0;
		this.#hookCount.afterResponse = 0;
		this.#hookCount.beforeError = 0;

		return this;
	}

	/**
	 * Updates the instance's default options after construction.
	 * Mirrors what the constructor accepts: headers and searchParams are merged onto
	 * the existing defaults; all other options overwrite the current value; hooks
	 * are appended via {@link addHooks}.
	 *
	 * @param options The options to apply. Accepts the same shape as the constructor.
	 * @returns This instance for method chaining.
	 */
	configure({ headers, searchParams, hooks, ...options }: DefaultRequestOptions): this {
		if (headers) {
			Transportr.#mergeHeaders(this.#options.headers, headers);
			// Header defaults changed — rebuild the no-body Content-Type-stripped template used by the fast path.
			this.#noBodyHeadersTemplate = new Headers(this.#options.headers);
			this.#noBodyHeadersTemplate.delete('content-type');
		}

		if (searchParams) { Transportr.#mergeSearchParams(this.#options.searchParams, searchParams) }

		// `options` is a fresh rest object; Object.assign is a no-op if it has no own keys, so skip the count check.
		Object.assign(this.#options, options);

		if (hooks) { this.addHooks(hooks) }

		return this;
	}

	/**
	 * Tears down this instance: clears all instance subscriptions and hooks.
	 * The instance should not be used after calling this method.
	 */
	destroy(): void {
		this.clearHooks();
		this.#eventBus.destroy();

		for (const k in this.#subCounts) { delete this.#subCounts[k] }
	}

	/**
	 * Sends a GET request. Awaiting the result resolves to the body decoded from the response Content-Type (typed `unknown`).
	 * Select a decoder synchronously to choose how the body is read and to send a matching `Accept` header.
	 *
	 * @param path The path to the resource you want to get.
	 * @param options The options for the request.
	 * @returns The pending response, which can be awaited directly or decoded with `json()`, `text()`, `blob()`, `arrayBuffer()`, `stream()` or `as()`.
	 * @example
	 * ```typescript
	 * const users = await api.get('/users').json<User[]>();
	 * const body = await api.get('/status'); // unknown, decoded by Content-Type
	 * ```
	 */
	get(path?: string, options?: RequestOptions): ResponsePromise {
		return this.#respond(path, options, { method: 'GET', body: undefined });
	}

	/**
	 * Sends a POST request with the given body.
	 *
	 * @param path The path to the endpoint you want to call.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns The pending response, which can be awaited directly or decoded with a selected decoder.
	 */
	post(path?: string, body?: RequestBody, options?: RequestOptions): ResponsePromise {
		return this.#respondWithBody('POST', path, body, options);
	}

	/**
	 * Sends a PUT request with the given body.
	 *
	 * @param path The path to the endpoint you want to call.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns The pending response, which can be awaited directly or decoded with a selected decoder.
	 */
	put(path?: string, body?: RequestBody, options?: RequestOptions): ResponsePromise {
		return this.#respondWithBody('PUT', path, body, options);
	}

	/**
	 * Sends a PATCH request with the given body.
	 *
	 * @param path The path to the endpoint you want to call.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns The pending response, which can be awaited directly or decoded with a selected decoder.
	 */
	patch(path?: string, body?: RequestBody, options?: RequestOptions): ResponsePromise {
		return this.#respondWithBody('PATCH', path, body, options);
	}

	/**
	 * Sends a DELETE request with an optional body.
	 *
	 * @param path The path to the resource you want to delete.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns The pending response, which can be awaited directly or decoded with a selected decoder.
	 */
	delete(path?: string, body?: RequestBody, options?: RequestOptions): ResponsePromise {
		return this.#respondWithBody('DELETE', path, body, options);
	}

	/**
	 * Sends a HEAD request.
	 *
	 * @param path The path to the resource you want to access.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the (normally empty) body decoded from the response Content-Type.
	 */
	head(path?: string, options?: RequestOptions): Promise<unknown> {
		return this.#execute(path, options, { method: 'HEAD' });
	}

	/**
	 * It returns a promise that resolves to the allowed request methods for the given resource path.
	 *
	 * @async
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the methods listed in the `Allow` header, or `undefined` when it is absent.
	 */
	async options(path?: string, options: RequestOptions = {}): Promise<string[] | undefined> {
		Transportr.#assertPath(path);

		const startTime = performance.now();
		let configuration = options;
		let operation: RequestOperation | undefined;

		try {
			const executed = await this.#executeRequest(path, options, { method: 'OPTIONS' }, startTime);
			({ configuration, operation } = executed.execution);
			const { response } = executed;

			const allowHeader = response.headers.get('allow');
			let allowedMethods: string[] | undefined;
			if (allowHeader) {
				const parts = allowHeader.split(',');
				allowedMethods = new Array(parts.length);
				for (let i = 0, length = parts.length; i < length; i++) {
					allowedMethods[i] = parts[i].trim();
				}
			}

			this.#publish({ name: RequestEvent.SUCCESS, data: allowedMethods, global: configuration.global });

			return allowedMethods;
		} catch (cause) {
			if (!operation && !(cause instanceof HttpError)) { throw Transportr.#toError(cause) }
			throw cause instanceof HttpError ? cause : await this.#handleError(path, undefined, { cause: Transportr.#toError(cause), timing: Transportr.#snapshotTiming(startTime) }, configuration);
		} finally {
			operation?.finish();
		}
	}

	/**
	 * Sends a request and resolves to the raw response. The caller owns the response body and should read it or call
	 * `dispose()` to release the request resources.
	 * @async
	 * @template T The caller-asserted JSON shape returned by `response.json()`.
	 * @param path The path to the endpoint you want to hit.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the disposable raw response.
	 * @throws {HttpError} If an error occurs during the request.
	 */
	async request<T = unknown>(path?: string, options: RequestOptions = {}): Promise<DisposableResponse<T>> {
		Transportr.#assertPath(path);

		const startTime = performance.now();
		let configuration = options;
		let operation: RequestOperation | undefined;

		try {
			const executed = await this.#executeRequest(path, options, {}, startTime);
			({ configuration, operation } = executed.execution);
			const ownedResponse = operation.wrapResponse(executed.response) as DisposableResponse<T>;

			this.#publish({ name: RequestEvent.SUCCESS, data: ownedResponse, global: configuration.global });

			return ownedResponse;
		} catch (cause) {
			if (!operation && !(cause instanceof HttpError)) { throw Transportr.#toError(cause) }
			throw cause instanceof HttpError ? cause : await this.#handleError(path, undefined, { cause: Transportr.#toError(cause), timing: Transportr.#snapshotTiming(startTime) }, configuration);
		} finally {
			operation?.finish();
		}
	}

	/**
	 * Gets the resource at the given path and parses its body as JSON, regardless of the response Content-Type.
	 * Equivalent to `get(path, options).json<T>()`.
	 *
	 * @template T The caller-asserted JSON shape (defaults to Json); it is not validated at runtime.
	 * @param path The path to the resource.
	 * @param options The options object to pass to the request.
	 * @returns A promise that resolves to the parsed JSON, or `undefined` for empty and no-content responses.
	 */
	getJson<T = Json>(path?: string, options?: RequestOptions): Promise<T | undefined> {
		return this.get(path, options).json<T>();
	}

	/**
	 * Gets the resource at the given path as text. Equivalent to `get(path, options).text()`.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the body text.
	 */
	getText(path?: string, options?: RequestOptions): Promise<string> {
		return this.get(path, options).text();
	}

	/**
	 * Sends a GET request decoded by a handler chosen from this instance's defaults. This is the execution seam that
	 * subclasses such as `DomTransportr` use to add typed conveniences; the handler's `accept` metadata is sent as the
	 * `Accept` header, exactly as with `get(path, options).as(handler)`.
	 * @template T The handler result type.
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selectHandler Chooses the response handler from the instance default request options.
	 * @returns A promise that resolves to the handler result.
	 */
	protected getWith<T>(path: string | undefined, options: RequestOptions | undefined, selectHandler: (defaults: Readonly<RequestOptions>) => ResponseHandler<T>): Promise<T> {
		const handler = selectHandler(this.#options);

		return this.get(path, options).as(handler);
	}

	/**
	 * It returns a blob from the specified path. Equivalent to `get(path, options).blob()`.
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to a Blob.
	 */
	getBlob(path?: string, options?: RequestOptions): Promise<Blob> {
		return this.get(path, options).blob();
	}

	/**
	 * It gets a buffer from the specified path. Equivalent to `get(path, options).arrayBuffer()`.
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to an ArrayBuffer.
	 */
	getBuffer(path?: string, options?: RequestOptions): Promise<ArrayBuffer> {
		return this.get(path, options).arrayBuffer();
	}

	/**
	 * It returns a readable stream of the response body from the specified path. Equivalent to `get(path, options).stream()`.
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to a ReadableStream, or `null` when the response has no body.
	 */
	getStream(path?: string, options?: RequestOptions): Promise<ReadableStream<Uint8Array> | null> {
		return this.get(path, options).stream();
	}

	/**
	 * Opens a Server-Sent Events stream and returns an AsyncIterable of typed events.
	 * Follows the EventStream specification for parsing event, data, id, and retry fields.
	 * Iteration ends when the server closes the stream or the request is aborted.
	 * The request uses POST when `options.body` is set, otherwise GET.
	 *
	 * @async
	 * @param path The path to the SSE endpoint.
	 * @param options The options for the request.
	 * @returns An AsyncIterable of parsed ServerSentEvent objects.
	 * @example
	 * ```typescript
	 * for await (const event of await api.getEventStream('/chat/completions', { body: { prompt } })) {
	 *   console.log(event.event, event.data);
	 * }
	 * ```
	 */
	async getEventStream(path?: string, options?: RequestOptions): Promise<DisposableAsyncIterable<ServerSentEvent>> {
		return this.#getParsedStream(path, options, { method: options?.body ? 'POST' : 'GET', headers: { accept: `${DefaultContentType.EVENT_STREAM}` } }, ({ sse }, maxRecordBytes) => sse({ maxRecordBytes }));
	}

	/**
	 * Opens an NDJSON (Newline Delimited JSON) stream and returns an AsyncIterable of typed JSON values.
	 * Each line is independently parsed as JSON, making it suitable for streaming large datasets
	 * or real-time JSON feeds.
	 *
	 * @async
	 * @template T The expected type of each JSON line (defaults to Json).
	 * @param path The path to the NDJSON endpoint.
	 * @param options The options for the request.
	 * @returns An AsyncIterable of parsed JSON values.
	 * @example
	 * ```typescript
	 * for await (const user of await api.getJsonStream<User>('/users/export')) {
	 *   processUser(user);
	 * }
	 * ```
	 */
	async getJsonStream<T = Json>(path?: string, options?: RequestOptions): Promise<DisposableAsyncIterable<T>> {
		return this.#getParsedStream(path, options, { method: 'GET', headers: { accept: `${DefaultContentType.NDJSON}` } }, ({ ndjson }, maxRecordBytes) => ndjson<T>({ maxRecordBytes }));
	}

	/**
	 * Opens a stream request, applies lifecycle hooks, and parses its successful response.
	 * Unlike decoded requests, the operation stays open until iteration completes, fails, returns early, or is disposed.
	 * The stream parsers load alongside the request; if loading fails or the request aborts first, the body is
	 * cancelled and the request rejects without reporting success.
	 * @param path The path to the streaming endpoint.
	 * @param options The request options.
	 * @param streamOptions Method-specific request defaults.
	 * @param selectParser Picks the parser from the stream module.
	 * @returns The parsed stream.
	 */
	async #getParsedStream<T>(path: string | undefined, options: RequestOptions | undefined, streamOptions: RequestOptions, selectParser: StreamParserSelector<T>): Promise<DisposableAsyncIterable<T>> {
		Transportr.#assertPath(path);

		const streamParsers = Transportr.#loadStreamParsers();
		// Observed now so a failed load is not reported as unhandled when the request itself fails first.
		void streamParsers.catch(() => {});

		let requestExecution: RequestExecutionConfiguration | undefined;
		let requestConfiguration = options ?? {};
		let operation: RequestOperation | undefined;
		let global: boolean;
		const startTime = performance.now();

		try {
			const executed = await this.#executeRequest(path, requestConfiguration, streamOptions, startTime, true);
			requestExecution = executed.execution;
			({ configuration: requestConfiguration, operation } = requestExecution);
			global = requestExecution.configuration.global;
			let { response } = executed;
			const { signal } = requestExecution.configuration;

			let parse: ResponseHandler<AsyncIterable<T>>;
			try {
				parse = selectParser(await unlessAborted(streamParsers, signal), requestConfiguration.maxStreamRecordBytes!);
				signal.throwIfAborted();
			} catch (cause) {
				await Transportr.#cancelResponseBody(response);
				throw cause;
			}

			this.#publish({ name: RequestEvent.SUCCESS, data: response, global });

			const reader = response.body?.getReader();
			if (reader) {
				operation.trackReader(reader);
				let readerReleased = false;
				const releaseReader = (): void => {
					if (!readerReleased) { readerReleased = true; reader.releaseLock() }
				};
				const body = new ReadableStream<Uint8Array>({
					/**
					 * Forwards response chunks to the parser body.
					 * @param controller The adapter stream controller.
					 */
					async pull(controller) {
						try {
							const result = await reader.read();
							if (result.done) { controller.close(); releaseReader() } else { controller.enqueue(result.value) }
						} catch (cause) { controller.error(cause); releaseReader() }
					},
					cancel: (reason) => { void reader.cancel(reason).catch(() => {}).finally(releaseReader) }
				});
				response = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
			}

			const stream = await parse(response);

			return {
				dispose: () => { operation!.abort() },
				/** @yields {T} Parsed items from the stream. */
				async *[Symbol.asyncIterator]() {
					try {
						for await (const item of stream) { yield item }
					} finally {
						operation!.finish();
					}
				}
			};
		} catch (cause) {
			operation?.finish();
			throw requestExecution === undefined ? Transportr.#toError(cause) : cause instanceof HttpError ? cause : await this.#handleError(path, undefined, { cause: Transportr.#toError(cause), timing: Transportr.#snapshotTiming(startTime) }, requestConfiguration);
		}
	}

	/**
	 * Creates the chainable pending response for a decoded request. The request runs on the next microtask, so a decoder
	 * selected synchronously sets the `Accept` header before configuration, hooks and fetch.
	 * @param path The path to the resource.
	 * @param userOptions The caller's options for the request.
	 * @param options Method-specific options, which take precedence over the caller's options.
	 * @returns The chainable pending response.
	 */
	#respond(path: string | undefined, userOptions: RequestOptions | undefined, options: RequestOptions): ResponsePromise {
		const globalGeneration = Transportr.#globalAbortGeneration;
		const ownGeneration = this.#abortGeneration;

		return new ResponsePromise((responseHandler) => {
			if (responseHandler?.accept) { options.headers = { accept: responseHandler.accept } }

			// abortAll() ran before this deferred request started, so run it with an aborted signal through the normal abort path.
			const abortedBeforeStart = globalGeneration !== Transportr.#globalAbortGeneration || ownGeneration !== this.#abortGeneration;

			return this.#execute(path, abortedBeforeStart ? { ...userOptions, signal: AbortSignal.abort(new DOMException('The operation was aborted.', SignalErrors.ABORT)) } : userOptions, options, responseHandler);
		});
	}

	/**
	 * Shared implementation for body-accepting HTTP methods (POST, PUT, PATCH, DELETE).
	 * @param method The HTTP method to use.
	 * @param path The request path.
	 * @param body The request body.
	 * @param options Additional request options.
	 * @returns The chainable pending response.
	 */
	#respondWithBody(method: RequestBodyMethod, path: string | undefined, body: RequestBody | undefined, options: RequestOptions | undefined): ResponsePromise {
		// Important: do NOT mutate `options` here — callers may reuse the same options reference across requests.
		// Build a fresh options object that overlays method/body via Object.assign on a new target (one allocation).
		const userOptions = options !== undefined ? Object.assign({}, options, { body, method }) : { body, method } satisfies RequestOptions;

		return this.#respond(path, userOptions, {});
	}

	/**
	 * Rejects request paths that are neither a string nor `undefined`, such as an options object or body passed in place of the path.
	 * @param path The request path.
	 * @throws {TypeError} If the path is not a string or `undefined`.
	 */
	static #assertPath(path: unknown): void {
		if (path !== undefined && typeof path !== 'string') {
			throw new TypeError(`The request path must be a string or undefined, received ${path === null ? 'null' : typeof path}. Pass request options as the second argument (or the third for body methods).`);
		}
	}

	/**
	 * It processes the request options and returns a new object with the processed options.
	 * Hot path: when no retry, no dedupe, and no upload/download progress tracking, this is essentially
	 * `fetch(url, options)` with two `Set` operations and one event publish bracket — all inner closures have been hoisted
	 * to private static helpers to avoid per-request allocations.
	 * @param path The path to the resource.
	 * @param execution The processed request execution configuration.
	 * @param normalizedUrl The URL finalized by beforeRequest hooks, when available.
	 * @returns A promise resolving to the typed response.
	 */
	async #request<T = unknown>(path: string | undefined, execution: RequestExecutionConfiguration, normalizedUrl?: URL): Promise<TypedResponse<T>> {
		const { configuration } = execution;
		const { global } = configuration;
		const retryConfig = Transportr.#normalizeRetryOptions(configuration.retry);
		const method = configuration.method ?? 'GET';
		const originalBody = configuration.body;
		// ReadableStream bodies are one-shot Fetch bodies. Without an explicit fresh-body factory,
		// retrying would submit a disturbed stream on the next attempt, so bypass replay safely.
		const canRetry = retryConfig.limit > 0 && retryConfig.methods.includes(method) && !(originalBody instanceof ReadableStream);
		const startTime = performance.now();

		const url = normalizedUrl ?? Transportr.#createUrl(this, path, configuration.searchParams);
		let dedupeKey: string | undefined;
		if (configuration.dedupe === true && (method === 'GET' || method === 'HEAD')) { dedupeKey = Transportr.#createDedupeKey(method, url, configuration) }

		if (dedupeKey !== undefined) {
			// An already-cancelled consumer must neither start nor join a shared fetch: leaving at once would abandon a new
			// entry and abort it for consumers that join before the producer settles.
			if (configuration.signal.aborted) { throw Transportr.#toAbortError(configuration.signal.reason) }

			const existing = Transportr.#inflightRequests.get(dedupeKey);
			if (existing) { return Transportr.#awaitDedupeConsumer(existing, configuration.signal, configuration.onDownloadProgress) }
		}

		// Set duplex for streaming requests in Node.js
		if (configuration.onUploadProgress && originalBody != null) {
			(configuration as RequestOptions & { duplex?: string }).duplex = 'half';
		} else if (originalBody instanceof ReadableStream) {
			(configuration as RequestOptions & { duplex?: string }).duplex = 'half';
		}

		if (dedupeKey === undefined) {
			const responsePromise = this.#doFetch<T>(url, configuration, path, method, canRetry, retryConfig, originalBody, configuration.onUploadProgress, startTime, global);
			return Transportr.#wrapDownloadProgress(await responsePromise, configuration.onDownloadProgress);
		}

		// Producer: drive the shared fetch off its own controller, decoupled from any single consumer's signal,
		// so no individual consumer's cancellation can abort the response other consumers are still awaiting.
		const controller = new AbortController();
		const producerOptions: RequestOptions = { ...configuration, signal: controller.signal };
		const producerPromise = this.#doFetch<T>(url, producerOptions, path, method, canRetry, retryConfig, originalBody, undefined, startTime, global);
		const entry: DedupeEntry = { promise: producerPromise, controller, refCount: 0, settled: false };
		Transportr.#inflightRequests.set(dedupeKey, entry);
		producerPromise.finally(() => {
			entry.settled = true;
			if (Transportr.#inflightRequests.get(dedupeKey) === entry) { Transportr.#inflightRequests.delete(dedupeKey) }
		}).catch(() => { /* observed via the consumer wait below; avoid an unhandled rejection on this bare promise */ });

		return Transportr.#awaitDedupeConsumer(entry, configuration.signal, configuration.onDownloadProgress);
	}

	/**
	 * Waits for a shared dedupe entry on behalf of one consumer (the original leader or a later follower),
	 * racing the shared producer promise against this consumer's own abort signal so that:
	 * - a consumer whose own signal aborts settles promptly with its own AbortError, without affecting any
	 *   other consumer sharing the same entry;
	 * - once every consumer sharing the entry has left (refCount reaches 0) before the producer settles, the shared producer fetch is
	 *   itself aborted, so cancelling all consumers reaches the producer.
	 * @param entry The shared dedupe entry.
	 * @param consumerSignal This consumer's own (already-composed user/timeout) abort signal, if any.
	 * @param onDownloadProgress This consumer's own download-progress callback, applied to its own response clone.
	 * @returns This consumer's own independent clone of the shared response.
	 */
	static async #awaitDedupeConsumer(entry: DedupeEntry, consumerSignal: AbortSignal | null | undefined, onDownloadProgress: ProgressEventHandler | undefined): Promise<Response> {
		entry.refCount++;

		try {
			if (!consumerSignal) {
				const response = await entry.promise;
				return Transportr.#wrapDownloadProgress(response.clone(), onDownloadProgress);
			}

			if (consumerSignal.aborted) { throw Transportr.#toAbortError(consumerSignal.reason) }

			const { promise: aborted, reject } = Promise.withResolvers<never>();
			const onAbort = (): void => { reject(Transportr.#toAbortError(consumerSignal.reason)) };

			consumerSignal.addEventListener('abort', onAbort, { once: true });

			try { return Transportr.#wrapDownloadProgress((await Promise.race([ entry.promise, aborted ])).clone(), onDownloadProgress) } catch (error) {
				throw error instanceof Error ? error : Transportr.#toAbortError(error);
			} finally {
				consumerSignal.removeEventListener('abort', onAbort);
			}
		} finally {
			entry.refCount--;
			if (entry.refCount === 0) {
				// Aborting after settlement would error the body streams of the clones already handed out.
				if (!entry.settled) {
					entry.controller.abort(new DOMException('The operation was aborted.', 'AbortError'));
				} else {
					// Every consumer holds its own clone, so release the unread original branch.
					entry.promise.then(RequestOperation.cancelResponseBody, () => {});
				}
			}
		}
	}

	/**
	 * Normalizes an AbortSignal's `reason` (which may be any value, including `undefined`) to an `Error`.
	 * @param reason The signal's abort reason.
	 * @returns The reason itself if it is already an `Error`, otherwise a generic `AbortError` `DOMException`.
	 */
	static #toAbortError(reason: unknown): Error {
		return reason instanceof Error ? reason : new DOMException('The operation was aborted.', 'AbortError');
	}

	/**
	 * Performs the underlying fetch with retry logic. Hoisted out of `#request` so the function body
	 * does not allocate a closure per request.
	 * @param url The fully-resolved request URL.
	 * @param requestOptions The processed request options.
	 * @param path The original request path (used in error/retry events).
	 * @param method The HTTP method.
	 * @param canRetry Whether the request is eligible for retry.
	 * @param retryConfig Normalized retry configuration.
	 * @param originalBody The original (pre-upload-wrap) body, needed to rebuild the upload stream on retry.
	 * @param onUploadProgress Optional upload progress callback.
	 * @param startTime The performance.now() timestamp captured at request start (for timing reporting).
	 * @param global Whether this request publishes to global event subscribers.
	 * @returns The typed response.
	 */
	async #doFetch<T>(url: URL, requestOptions: RequestOptions, path: string | undefined, method: string, canRetry: boolean, retryConfig: RetryConfiguration, originalBody: RequestBody | undefined, onUploadProgress: ProgressEventHandler | undefined, startTime: number, global: boolean): Promise<TypedResponse<T>> {
		let attempt = 0;
		const fetchFn = (requestOptions.fetch ?? fetch) as (input: RequestInfo | URL, init?: RequestOptions) => Promise<TypedResponse<T>>;

		while (true) {
			if (onUploadProgress) { await Transportr.#wrapUploadBody(requestOptions, originalBody, onUploadProgress) }

			let response: TypedResponse<T>;
			try {
				response = await fetchFn(url, requestOptions);
			} catch (cause) {
				if (cause instanceof HttpError) { throw cause }

				if (requestOptions.signal?.aborted) {
					throw await this.#handleError(path, undefined, { cause: cause as Error, url, method, timing: Transportr.#snapshotTiming(startTime) }, requestOptions);
				}

				// Fetch reports network failures as TypeError. Other exceptions from a custom
				// transport are application/configuration failures and must not be retried.
				if (cause instanceof TypeError && canRetry && attempt < retryConfig.limit) {
					const nextAttempt = attempt + 1;
					const delayMs = Transportr.#getRetryDelay(retryConfig, nextAttempt);
					if (Transportr.#fitsRetryBudget(delayMs, requestOptions.timeout, startTime)) {
						attempt = nextAttempt;
						this.#publish({ name: RequestEvent.RETRY, data: { attempt, error: cause.message, method, path, timing: Transportr.#snapshotTiming(startTime) }, global });
						await Transportr.#retryDelay(delayMs, requestOptions.signal ?? undefined);
						continue;
					}
				}

				throw await this.#handleError(path, undefined, { cause: cause as Error, url, method, timing: Transportr.#snapshotTiming(startTime) }, requestOptions);
			}

			if (!response.ok) {
				if (canRetry && attempt < retryConfig.limit && retryConfig.statusCodes.includes(response.status)) {
					const nextAttempt = attempt + 1;
					const retryAfterHeader = response.headers.get('retry-after');
					const retryAfterDelay = Transportr.#parseRetryAfter(retryAfterHeader);
					const delayMs = retryAfterDelay ?? Transportr.#getRetryDelay(retryConfig, nextAttempt);
					if (Transportr.#fitsRetryBudget(delayMs, requestOptions.timeout, startTime)) {
						attempt = nextAttempt;
						await Transportr.#cancelResponseBody(response);
						this.#publish({ name: RequestEvent.RETRY, data: { attempt, status: response.status, method, path, timing: Transportr.#snapshotTiming(startTime) }, global });
						await Transportr.#retryDelay(delayMs, requestOptions.signal ?? undefined);
						continue;
					}
				}

				// Capture response body for error diagnostics (bounded up to 64 KB).
				let entity: ResponseBody | undefined;
				if (requestOptions.captureErrorBody !== false) {
					const reader = response.body?.getReader();
					try {
						if (reader) {
							const maxBytes = requestOptions.maxErrorBodyBytes!;
							// Grows with the body instead of committing the full cap up front for every error.
							const buffer = new ArrayBuffer(0, { maxByteLength: maxBytes });
							const bytes = new Uint8Array(buffer);
							while (buffer.byteLength < maxBytes) {
								const { done, value } = await reader.read();
								if (done || !value) { break }
								const offset = buffer.byteLength;
								const length = Math.min(value.byteLength, maxBytes - offset);
								buffer.resize(offset + length);
								bytes.set(value.subarray(0, length), offset);
							}
							// TextDecoder rejects views over resizable buffers.
							entity = Transportr.#decodeUtf8Prefix(new Uint8Array(buffer.transferToFixedLength()));
						}
					} catch { /* body may be unavailable */ }
					finally {
						if (reader) { await Transportr.#cancelReader(reader) }
					}
				} else {
					await Transportr.#cancelResponseBody(response);
				}

				throw await this.#handleError(path, response, { entity, url, method, timing: Transportr.#snapshotTiming(startTime) }, requestOptions);
			}

			return response;
		}
	}

	/**
	 * Loads the Content-Type resolver once.
	 * @returns A promise for the Content-Type resolver.
	 */
	static #loadContentTypeResolver(): Promise<typeof ContentTypeResolver> {
		return Transportr.#contentTypeResolverLoad ??= import('./content-type-resolver.js').then((resolver) => Transportr.#contentTypeResolver = resolver, (cause: unknown) => {
			Transportr.#contentTypeResolverLoad = undefined;
			throw cause;
		});
	}

	/**
	 * Waits for the Content-Type resolver while a response is pending. If loading fails or the request aborts first,
	 * the response body is cancelled before rejecting.
	 * @param response The response awaiting a handler.
	 * @param signal The request signal.
	 * @returns The loaded Content-Type resolver.
	 */
	static async #awaitContentTypeResolver(response: Response, signal: AbortSignal | undefined): Promise<typeof ContentTypeResolver> {
		try {
			const resolver = await unlessAborted(Transportr.#loadContentTypeResolver(), signal);
			signal?.throwIfAborted();

			return resolver;
		} catch (cause) {
			await Transportr.#cancelResponseBody(response);
			throw cause;
		}
	}

	/**
	 * Loads the stream parser module once.
	 * @returns A promise for the stream parser module.
	 */
	static #loadStreamParsers(): Promise<typeof StreamParsers> {
		return Transportr.#streamParsers ??= import('./stream.js').catch((cause: unknown) => {
			Transportr.#streamParsers = undefined;
			throw cause;
		});
	}

	/**
	 * Cancels a response body, releasing unread bytes when the response is abandoned.
	 * @param response The response whose body should be cancelled.
	 */
	static async #cancelResponseBody(response: Response): Promise<void> {
		try { await response.body?.cancel() } catch { /* ignore */ }
	}

	/**
	 * Cancels and unlocks a reader after bounded diagnostic capture or a read failure.
	 * @param reader The body reader to release.
	 */
	static async #cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
		try { await reader.cancel() } catch { /* ignore */ }
		reader.releaseLock();
	}

	/**
	 * Decodes a bounded byte prefix without turning a truncated UTF-8 sequence into a replacement character.
	 * @param bytes The captured UTF-8 bytes.
	 * @returns The decoded complete UTF-8 prefix.
	 */
	static #decodeUtf8Prefix(bytes: Uint8Array): string {
		let length = bytes.byteLength;
		let continuationBytes = 0;

		while (continuationBytes < length && (bytes[length - continuationBytes - 1] & 0xc0) === 0x80) { continuationBytes++ }

		const leadIndex = length - continuationBytes - 1;
		if (leadIndex >= 0) {
			const lead = bytes[leadIndex];
			const sequenceLength = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc2 ? 2 : 1;

			if (sequenceLength > continuationBytes + 1) { length = leadIndex }
		}

		return new TextDecoder().decode(bytes.subarray(0, length));
	}

	/**
	 * Wraps the request body with a progress-tracking TransformStream.
	 * Re-creates the stream from the original body on each call so retries get a fresh stream.
	 * @param requestOptions Mutable request options whose `body` will be replaced with the wrapped stream.
	 * @param originalBody The original body before any wrapping.
	 * @param progressEventHandler The progress callback (already validated as defined by the caller).
	 */
	static async #wrapUploadBody(requestOptions: RequestOptions, originalBody: RequestBody | undefined, progressEventHandler: NonNullable<ProgressEventHandler>): Promise<void> {
		if (originalBody == null || originalBody instanceof FormData || originalBody instanceof URLSearchParams) { return }

		// If the original body is already a ReadableStream, its total size is unknown.
		if (originalBody instanceof ReadableStream) {
			requestOptions.body = originalBody.pipeThrough(Transportr.#createProgressTransformer(progressEventHandler));
			return;
		}

		const byteBuffer = await Transportr.#getByteBuffer(originalBody);

		requestOptions.body = new ReadableStream<Uint8Array>({
			/**
			 * Enqueues the initial bytes and closes the stream.
			 * @param controller The stream controller.
			 */
			start(controller) {
				controller.enqueue(byteBuffer);
				controller.close();
			}
		}).pipeThrough(Transportr.#createProgressTransformer(progressEventHandler, byteBuffer.byteLength));
	}

	/**
	 * Wraps the response body with a progress-tracking TransformStream when onDownloadProgress is set.
	 * @param response The response to potentially wrap.
	 * @param progressEventHandler The progress callback (optional).
	 * @returns The original response or a new response with progress tracking.
	 */
	static #wrapDownloadProgress<T>(response: TypedResponse<T>, progressEventHandler?: ProgressEventHandler): TypedResponse<T> {
		if (!progressEventHandler || !response.body) { return response }

		const contentLength = response.headers.get('content-length')?.trim();
		const contentEncoding = response.headers.get('content-encoding')?.trim().toLowerCase();
		const encodedTotal = contentLength && /^\d+$/.test(contentLength) ? Number(contentLength) : null;
		const total = encodedTotal !== null && Number.isSafeInteger(encodedTotal) && !response.redirected && (!contentEncoding || contentEncoding === 'identity') ? encodedTotal : null;

		const wrappedBody = response.body.pipeThrough(Transportr.#createProgressTransformer(progressEventHandler, total));
		const wrappedResponse = new Response(wrappedBody, { status: response.status, statusText: response.statusText, headers: response.headers }) as TypedResponse<T>;

		Transportr.#copyResponseMetadata(response, wrappedResponse);

		return wrappedResponse;
	}

	/**
	 * Copies the response metadata that cannot be supplied to the Response constructor.
	 * The clone override keeps those properties intact without changing native body/clone semantics.
	 * @param source The response whose metadata should be preserved.
	 * @param target The response wrapping the progress-tracking body.
	 */
	static #copyResponseMetadata(source: Response, target: Response): void {
		for (const property of [ 'url', 'redirected', 'type' ] as const) {
			try { Object.defineProperty(target, property, { value: source[property], writable: false }) } catch { /* ignore */ }
		}

		/**
		 * Preserves native clone receiver behavior and wrapped-response metadata.
		 * @returns The cloned response.
		 */
		const clone = function(this: Response): Response {
			const clonedResponse = Response.prototype.clone.call(this);

			if (this === target) { Transportr.#copyResponseMetadata(target, clonedResponse) }

			return clonedResponse;
		};

		Object.defineProperty(target, 'clone', { value: clone, writable: false });
	}

	/**
	 * Creates a TransformStream that tracks bytes passing through it and reports progress.
	 * The total is fixed at creation time — both call sites already know it (or know it's unknowable) before streaming starts.
	 * @param onProgress The progress callback to invoke per chunk.
	 * @param total The total size in bytes, or 0 for an unknown upload size. Download callers pass null
	 * when an encoded response length cannot be compared with decoded bytes.
	 * @returns A TransformStream that passes chunks through unchanged while reporting progress.
	 */
	static #createProgressTransformer(onProgress: ProgressEventHandler, total: number | null = 0): TransformStream<Uint8Array, Uint8Array> {
		let loaded = 0;

		return new TransformStream<Uint8Array, Uint8Array>({
			/**
			 * Tracks bytes and invokes the progress callback.
			 * @param chunk The data chunk.
			 * @param controller The transform controller.
			 */
			transform(chunk, controller) {
				loaded += chunk.byteLength;
				onProgress({ loaded, total, percentage: total !== null && total > 0 ? Math.round((loaded / total) * 100) : null });
				controller.enqueue(chunk);
			}
		});
	}

	/**
	 * Converts various types of request bodies into a Uint8Array.
	 * @param body The original request body.
	 * @returns A promise that resolves to a Uint8Array representing the body.
	 */
	static async #getByteBuffer(body: BufferableRequestBody): Promise<Uint8Array> {
		switch (true) {
			case typeof body === 'string': return new TextEncoder().encode(body);
			case body instanceof Blob: return new Uint8Array(await body.arrayBuffer());
			case isArrayBuffer(body): return new Uint8Array(body);
			case ArrayBuffer.isView(body): return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
			default: return new TextEncoder().encode(JSON.stringify(body));
		}
	}

	/**
	 * Captures a RequestTiming snapshot from a start timestamp to now.
	 * @param startTime The start timestamp from `performance.now()`.
	 * @returns Timing information for the request.
	 */
	static #snapshotTiming(startTime: number): RequestTiming {
		const end = performance.now();

		return { start: startTime, end, duration: end - startTime };
	}

	/**
	 * Normalizes a retry option into a full RetryOptions object.
	 * @param retry The retry option from request options.
	 * @returns Normalized retry configuration.
	 */
	static #normalizeRetryOptions(retry?: number | RetryOptions): RetryConfiguration {
		if (retry === undefined) { return Transportr.#noRetryConfig }

		if (typeof retry === 'number') {
			Transportr.#validateRetryNumber(retry, 'limit', true);
			return { limit: retry, statusCodes: [ ...retryStatusCodes ], methods: [ ...retryMethods ], delay: retryDelay, backoffFactor: retryBackoffFactor };
		}

		const normalized: RetryConfiguration = {
			limit: retry.limit ?? 0,
			statusCodes: [ ...(retry.statusCodes ?? retryStatusCodes) ],
			methods: [ ...(retry.methods ?? retryMethods) ],
			delay: retry.delay ?? retryDelay,
			backoffFactor: retry.backoffFactor ?? retryBackoffFactor
		};

		Transportr.#validateRetryNumber(normalized.limit, 'limit', true);
		if (typeof normalized.delay === 'number') { Transportr.#validateRetryNumber(normalized.delay, 'delay') }
		Transportr.#validateRetryNumber(normalized.backoffFactor, 'backoffFactor');

		return normalized;
	}

	/**
	 * Validates retry numbers before they can affect attempt counts or timer arithmetic.
	 * @param value The retry number to validate.
	 * @param name The retry option name used in the error message.
	 * @param integer Whether the value must be an integer.
	 */
	static #validateRetryNumber(value: number, name: string, integer = false): void {
		if (!Number.isFinite(value) || value < 0 || (integer && !Number.isSafeInteger(value))) {
			throw new RangeError(`Retry ${name} must be a finite ${integer ? 'non-negative integer' : 'non-negative number'}`);
		}

		if (name === 'delay' && value > maxTimerDelay) { throw new RangeError(`Retry ${name} exceeds the maximum supported timer delay`) }
	}

	/**
	 * Validates a byte budget before it can control allocation or stream parsing.
	 * @param value The byte budget to validate.
	 * @param name The option name used in the error message.
	 */
	static #validateByteLimit(value: number | undefined, name: string): void {
		if (value === undefined || (Number.isFinite(value) && Number.isSafeInteger(value) && value >= 0)) { return }

		throw new RangeError(`${name} must be a finite non-negative safe integer`);
	}

	/**
	 * Calculates the delay before a retry attempt.
	 * @param delay The base delay in milliseconds, or a function that returns the delay.
	 * @param attempt The current attempt number (1-based).
	 * @returns The validated delay in milliseconds.
	 */
	static #getRetryDelay({ delay, backoffFactor }: RetryConfiguration, attempt: number): number {
		const ms = typeof delay === 'function' ? delay(attempt) : delay * (backoffFactor ** (attempt - 1));
		Transportr.#validateRetryNumber(ms, 'computed delay');
		return ms > maxTimerDelay ? Infinity : ms;
	}

	/**
	 * Returns whether a retry delay fits within the request timeout still available.
	 * @param delayMs The delay before the next attempt.
	 * @param timeout The configured request timeout.
	 * @param startTime The monotonic request start time.
	 * @returns Whether the delay fits the remaining timeout budget.
	 */
	static #fitsRetryBudget(delayMs: number, timeout: number | undefined, startTime: number): boolean {
		if (!Number.isFinite(delayMs) || delayMs > maxTimerDelay) { return false }
		if (timeout === undefined || timeout === Infinity) { return true }
		return delayMs <= timeout - (performance.now() - startTime);
	}

	/**
	 * Parses the two HTTP Retry-After forms without accepting numeric prefixes or overflow.
	 * @param value The raw Retry-After header value.
	 * @returns The delay in milliseconds, or undefined for an invalid value.
	 */
	static #parseRetryAfter(value: string | null): number | undefined {
		if (value === null) { return undefined }
		const trimmed = value.trim();
		if (/^\d+$/.test(trimmed)) {
			const seconds = Number(trimmed);
			return Number.isSafeInteger(seconds) && seconds <= Number.MAX_SAFE_INTEGER / 1000 ? seconds * 1000 : Infinity;
		}

		const parsedDate = Date.parse(trimmed);
		if (!Number.isFinite(parsedDate)) { return undefined }
		const delay = Math.max(0, parsedDate - Date.now());
		return delay > maxTimerDelay ? Infinity : delay;
	}

	/**
	 * Waits for a validated retry delay and releases its abort listener on every exit.
	 * @param ms The delay in milliseconds.
	 * @param signal Optional AbortSignal to cancel delay immediately.
	 * @returns A promise that resolves after the delay.
	 */
	static #retryDelay(ms: number, signal?: AbortSignal): Promise<void> {
		if (signal?.aborted) {
			const reason = signal.reason instanceof Error ? signal.reason : new DOMException('The operation was aborted', 'AbortError');
			return Promise.reject(reason);
		}

		return new Promise((resolve, reject) => {
			const onAbort = () => {
				clearTimeout(timer);
				signal?.removeEventListener('abort', onAbort);
				const reason = signal?.reason instanceof Error ? signal.reason : new DOMException('The operation was aborted', 'AbortError');
				reject(reason);
			};

			const timer = setTimeout(() => {
				signal?.removeEventListener('abort', onAbort);
				resolve();
			}, ms);

			signal?.addEventListener('abort', onAbort, { once: true });
		});
	}

	/**
	 * Build a stable dedupe key for safe GET/HEAD requests without conflating different effective identities.
	 * Returns `undefined` when the request's identity cannot be safely established from `requestOptions` alone,
	 * in which case the caller must treat the request as ineligible for sharing (never look up or populate the
	 * in-flight map). Two ambiguous cases are bypassed rather than guessed at:
	 * - `credentials` is anything other than `'omit'` — the Fetch default (`'same-origin'`) and `'include'` can
	 *   both send ambient cookies that never appear in `Headers` and therefore cannot be included in the key.
	 * - A custom `fetch` transport is supplied — a different transport is not guaranteed to produce the same
	 *   response for the same URL/headers (e.g. mTLS, proxying, or per-call auth applied outside of headers).
	 * The returned key is never logged; it may embed sensitive header values (e.g. `authorization`, `cookie`)
	 * purely to distinguish identities as an opaque, process-internal Map key.
	 * @param method The HTTP method (GET or HEAD).
	 * @param url The request URL.
	 * @param requestOptions The processed request options (headers, credentials, cache/mode/redirect/referrer/integrity, custom fetch).
	 * @returns An unambiguous string identifying the request for deduplication, or `undefined` if unsafe to share.
	 */
	static #createDedupeKey(method: string, url: URL, requestOptions: RequestOptions): string | undefined {
		if (requestOptions.fetch !== undefined) { return undefined }

		const credentials = requestOptions.credentials ?? 'same-origin';
		if (credentials !== 'omit') { return undefined }

		const headerEntries: [ string, string ][] = [];
		if (requestOptions.headers !== undefined) {
			for (const [ name, value ] of new Headers(requestOptions.headers)) {
				if (!Transportr.#dedupeIgnoredHeaderNames.has(name)) { headerEntries.push([ name, value ]) }
			}
			headerEntries.sort(([ a ], [ b ]) => a.localeCompare(b));
		}

		const { cache, mode, redirect, referrer, referrerPolicy, integrity } = requestOptions;

		return JSON.stringify([ method, url.href, credentials, cache, mode, redirect, referrer, referrerPolicy, integrity, headerEntries ]);
	}

	/**
	 * Runs the beforeRequest hook chain (global → instance → per-request).
	 * Returns immediately if no hooks of any kind are registered, allocating nothing.
	 * @param requestOptions Mutable request options (hooks may patch via Object.assign).
	 * @param url The current request URL.
	 * @param perRequest Per-request beforeRequest hooks, if any.
	 * @returns The (possibly rebuilt) request URL.
	 */
	async #runBeforeRequestHooks(requestOptions: RequestOptions, url: URL, perRequest: BeforeRequestHook[] | undefined): Promise<URL> {
		const globalHooks = Transportr.#globalHooks.beforeRequest;
		const instanceHooks = this.#hooks.beforeRequest;
		const perRequestLength = perRequest === undefined ? 0 : perRequest.length;

		if (globalHooks.length === 0 && instanceHooks.length === 0 && perRequestLength === 0) { return url }

		await this.#runHookLayers(globalHooks, instanceHooks, perRequest, perRequestLength, async hook => {
			const result = await hook(requestOptions, url);
			if (result) { Object.assign(requestOptions, result); if (result.searchParams !== undefined) { Transportr.#mergeSearchParams(url.searchParams, result.searchParams) } }
		});

		return url;
	}

	/**
	 * Traverses global, instance, and per-request hook arrays in order.
	 * @param globalHooks Global hooks.
	 * @param instanceHooks Instance hooks.
	 * @param perRequestHooks Per-request hooks.
	 * @param perRequestLength The per-request length captured before traversal.
	 * @param runHook Executes one hook with its phase-specific inputs and outputs.
	 */
	async #runHookLayers<T>(globalHooks: readonly T[], instanceHooks: readonly T[], perRequestHooks: readonly T[] | undefined, perRequestLength: number, runHook: (hook: T) => Promise<void>): Promise<void> {
		// Run global hooks first.
		for (let i = 0, length = globalHooks.length; i < length; i++) { await runHook(globalHooks[i]) }

		// Run instance hooks next.
		for (let i = 0, length = instanceHooks.length; i < length; i++) { await runHook(instanceHooks[i]) }

		// Run per-request hooks last.
		for (let i = 0; i < perRequestLength; i++) { await runHook(perRequestHooks![i]) }
	}

	/**
	 * Runs the afterResponse hook chain (global → instance → per-request).
	 * Returns the input response untouched when no hooks are registered.
	 * @param response The current response.
	 * @param requestOptions The original request options passed to each hook.
	 * @param perRequest Per-request afterResponse hooks, if any.
	 * @returns The (possibly replaced) response.
	 */
	async #runAfterResponseHooks(response: Response, requestOptions: RequestOptions, perRequest: AfterResponseHook[] | undefined): Promise<Response> {
		const globalHooks = Transportr.#globalHooks.afterResponse;
		const instanceHooks = this.#hooks.afterResponse;
		const perRequestLength = perRequest === undefined ? 0 : perRequest.length;

		if (globalHooks.length === 0 && instanceHooks.length === 0 && perRequestLength === 0) { return response }

		await this.#runHookLayers(globalHooks, instanceHooks, perRequest, perRequestLength, async hook => {
			const result = await hook(response, requestOptions);
			if (result) { response = result }
		});

		return response;
	}

	/**
	 * Runs the beforeError hook chain (global → instance → per-request).
	 * Returns the input error untouched when no hooks are registered.
	 * @param error The current HttpError.
	 * @param perRequest Per-request beforeError hooks, if any.
	 * @returns The (possibly transformed) error.
	 */
	async #runBeforeErrorHooks(error: HttpError, perRequest: BeforeErrorHook[] | undefined): Promise<HttpError> {
		const globalHooks = Transportr.#globalHooks.beforeError;
		const instanceHooks = this.#hooks.beforeError;
		const perRequestLength = perRequest === undefined ? 0 : perRequest.length;

		if (globalHooks.length === 0 && instanceHooks.length === 0 && perRequestLength === 0) { return error }

		await this.#runHookLayers(globalHooks, instanceHooks, perRequest, perRequestLength, async hook => {
			const result = await hook(error);
			if (result instanceof HttpError) { error = result }
		});

		return error;
	}

	/**
	 * Runs shared setup, hook, fetch, and response-hook stages for a request mode.
	 * @param path The normalized request path.
	 * @param userOptions The caller's options.
	 * @param options Method-specific options.
	 * @param startTime The request's start time for error timing.
	 * @param finishBeforeError Whether this mode finishes ownership before processing pipeline errors.
	 * @returns The owned execution and response; each public route retains its completion timing.
	 */
	async #executeRequest(path: string | undefined, userOptions: RequestOptions, options: RequestOptions, startTime = performance.now(), finishBeforeError = false): Promise<ExecutedRequest> {
		let execution: RequestExecutionConfiguration | undefined;

		try {
			execution = this.#processRequestOptions(userOptions, options);
			const { configuration, operation } = execution;
			const requestHooks = configuration.hooks;

			// Run before-request hooks to allow modifications to the URL and configuration.
			const url = await this.#runBeforeRequestHooks(configuration, Transportr.#createUrl(this, path, configuration.searchParams), requestHooks?.beforeRequest);

			configuration.signal = operation.signalController.signal;

			Transportr.#applyXsrf(configuration, url, this.#origin);

			let response = await this.#request(path, execution, url);
			operation.trackResponse(response);
			response = await this.#runAfterResponseHooks(response, configuration, requestHooks?.afterResponse);
			operation.trackResponse(response);

			return { execution, response };
		} catch (cause) {
			const errorOptions = execution?.configuration ?? { ...userOptions, global: userOptions.global ?? this.#options.global };
			const originalError = Transportr.#toError(cause);
			const hasBeforeErrorHooks = Transportr.#globalHooks.beforeError.length > 0 || this.#hooks.beforeError.length > 0 || (userOptions.hooks?.beforeError?.length ?? 0) > 0;

			if (finishBeforeError) { execution?.operation.finish() }

			const error = cause instanceof HttpError ? cause : await this.#handleError(path, undefined, { cause: originalError, timing: Transportr.#snapshotTiming(startTime) }, errorOptions);

			if (!finishBeforeError) { execution?.operation.finish() }

			if (!execution && !hasBeforeErrorHooks && !(cause instanceof HttpError)) { throw originalError }

			throw error;
		}
	}

	/**
	 * Runs a decoded request: the shared pipeline followed by the selected response handler, or the handler resolved
	 * from the response Content-Type when none was selected.
	 * @param path The path to the resource.
	 * @param userOptions The user options for the request.
	 * @param options The method-specific options for the request.
	 * @param responseHandler The selected response handler, if any.
	 * @returns A promise that resolves to the decoded response body.
	 */
	async #execute(path: string | undefined, userOptions: RequestOptions = {}, options: RequestOptions = {}, responseHandler?: ResponseHandler): Promise<unknown> {
		Transportr.#assertPath(path);

		let requestConfiguration = userOptions;
		let operation: RequestOperation | undefined;
		let global: boolean;
		const startTime = performance.now();

		// Start loading the Content-Type resolver so it overlaps the network request.
		if (!responseHandler && !Transportr.#contentTypeResolver) { void Transportr.#loadContentTypeResolver().catch(() => {}) }

		try {
			const { execution: requestExecution, response } = await this.#executeRequest(path, userOptions, options, startTime);
			({ configuration: requestConfiguration, operation } = requestExecution);
			global = requestExecution.configuration.global;

			try {
				let handler = responseHandler;
				if (!handler && response.status !== 204 && response.status !== 205) {
					const contentType = response.headers.get('content-type');
					if (contentType) {
						const resolver = Transportr.#contentTypeResolver ?? await Transportr.#awaitContentTypeResolver(response, requestConfiguration.signal ?? undefined);
						handler = resolver.resolveResponseHandler(contentType, Transportr.#contentTypeHandlers);
					}
				}

				if (!handler) { await Transportr.#cancelResponseBody(response) }
				const data = await handler?.(response, { ...requestConfiguration.elementAttributes, signal: requestConfiguration.signal ?? undefined });

				this.#publish({ name: RequestEvent.SUCCESS, data, global });

				return data;
			} catch (cause) {
				throw await this.#handleError(path, response, { cause: cause as Error, timing: Transportr.#snapshotTiming(startTime) }, requestConfiguration);
			}
		} catch (cause) {
			throw !operation
				? Transportr.#toError(cause)
				: cause instanceof HttpError
					? cause
					: await this.#handleError(path, undefined, { cause: Transportr.#toError(cause), timing: Transportr.#snapshotTiming(startTime) }, requestConfiguration);
		} finally {
			operation?.finish();
		}
	}

	/**
	 * Converts an unknown thrown value into an Error.
	 * @param cause The value thrown by the request setup or execution path.
	 * @returns The value itself when it is an Error, otherwise an Error describing it.
	 */
	static #toError(cause: unknown): Error {
		return cause instanceof Error ? cause : new Error(String(cause));
	}

	/**
	 * Creates a new set of options for a request.
	 * @param options The user options for the request.
	 * @param userOptions The default options for the request.
	 * @returns A new set of options for the request.
	 */
	static #createOptions({ headers: userHeaders, searchParams: userSearchParams, ...userOptions }: DefaultRequestOptions, { headers, searchParams, ...options }: DefaultRequestOptions): DefaultRequestConfiguration {
		headers = Transportr.#mergeHeaders(new Headers(), userHeaders, headers);
		searchParams = Transportr.#mergeSearchParams(new URLSearchParams(), userSearchParams, searchParams);

		return { ...objectMerge(options, userOptions)!, headers, searchParams };
	}

	/**
	 * Merges user and request headers into the target Headers object.
	 * @param target The target Headers object.
	 * @param headerSources Variable number of header sources to merge.
	 * @returns The merged Headers object.
	 */
	static #mergeHeaders(target: Headers, ...headerSources: (RequestHeaders | undefined)[]): Headers {
		for (const headers of headerSources) {
			if (headers === undefined) { continue }

			for (const [ name, value ] of Array.isArray(headers) || headers instanceof Headers ? headers : Object.entries(headers)) {
				if (value !== undefined) { target.set(name, value) }
			}
		}

		return target;
	}

	/**
	 * Merges user and request search parameters into the target URLSearchParams object.
	 * Keys from a later source replace the same keys from earlier sources; repeated keys within one source are preserved.
	 * @param target The target URLSearchParams object.
	 * @param sources The search parameters to merge.
	 * @returns The merged URLSearchParams object.
	 */
	static #mergeSearchParams(target: URLSearchParams, ...sources: (SearchParameters | undefined)[]): URLSearchParams {
		for (const searchParams of sources) {
			if (searchParams === undefined) { continue }

			if (searchParams instanceof URLSearchParams || typeof searchParams === 'string' || Array.isArray(searchParams)) {
				const entries = new URLSearchParams(searchParams);
				for (const name of new Set(entries.keys())) { target.delete(name) }
				for (const [ name, value ] of entries) { target.append(name, value) }
				continue;
			}

			for (const [ name, value ] of Object.entries(searchParams)) {
				if (value !== undefined) { target.set(name, String(value)) }
			}
		}

		return target;
	}

	/**
	 * Processes request options by merging user, instance, and method-specific options.
	 *
	 * Hot path optimizations:
	 *  - No parameter destructuring (avoids two transient rest objects per call).
	 *  - Skips Headers/URLSearchParams construction entirely when neither user nor method overrides supply them.
	 *  - Reuses the pre-stripped `_noBodyHeadersTemplate` for non-body methods so we never have to delete `content-type` per request.
	 *  - Builds `requestOptions` via `Object.assign` with a stable property order to keep V8 hidden classes monomorphic.
	 * @param userOptions The user-provided options for the request.
	 * @param options Additional method-specific options.
	 * @returns Processed request options with signal controller and global flag.
	 */
	#processRequestOptions(userOptions: RequestOptions, options: RequestOptions): RequestExecutionConfiguration {
		const { headers: optHeaders, searchParams: optSearchParams } = options;
		const { headers: userHeaders, searchParams: userSearchParams, body: userBody } = userOptions;
		const method = options.method ?? userOptions.method ?? this.#options.method ?? 'GET';
		const isBodyMethod = isRequestBodyMethod(method);

		// Headers fast path: when the method strips Content-Type AND there are no overrides, clone the pre-stripped template.
		let headers: Headers;
		if (!isBodyMethod && userHeaders === undefined && optHeaders === undefined) {
			headers = new Headers(this.#noBodyHeadersTemplate);
		} else {
			headers = new Headers(this.#options.headers);

			if (userHeaders !== undefined || optHeaders !== undefined) { Transportr.#mergeHeaders(headers, userHeaders, optHeaders) }
		}

		// SearchParams fast path: skip construction entirely when both inputs and instance defaults are empty.
		const instanceSearchParams = this.#options.searchParams;
		const hasInstanceSearchParams = instanceSearchParams.size > 0;
		let searchParams: URLSearchParams;

		if (!hasInstanceSearchParams && userSearchParams === undefined && optSearchParams === undefined) {
			searchParams = new URLSearchParams();
		} else {
			searchParams = new URLSearchParams(instanceSearchParams);

			if (userSearchParams !== undefined || optSearchParams !== undefined) { Transportr.#mergeSearchParams(searchParams, userSearchParams, optSearchParams) }
		}

		// Build requestOptions via Object.assign to avoid the rest-object allocations the spread/destructure pattern produces.
		// Object.assign copies explicit `undefined` properties, so a user-passed `{ method: undefined }` correctly overrides the instance default for the value handed to fetch — we only use the local `method` var for retry/dedupe routing.
		const requestOptions = Object.assign({} as RequestOptions, this.#options, userOptions, options);

		requestOptions.headers = headers;
		requestOptions.searchParams = searchParams;
		// An explicit `undefined` from instance or request options must not erase the documented defaults.
		requestOptions.maxErrorBodyBytes ??= Transportr.#defaultRequestOptions.maxErrorBodyBytes;
		requestOptions.maxStreamRecordBytes ??= Transportr.#defaultRequestOptions.maxStreamRecordBytes;

		// Validate byte limits for error and stream bodies before proceeding with request construction.
		Transportr.#validateByteLimit(requestOptions.maxErrorBodyBytes, 'maxErrorBodyBytes');
		Transportr.#validateByteLimit(requestOptions.maxStreamRecordBytes, 'maxStreamRecordBytes');

		const contentTypeHeaderName = 'content-type';

		if (isBodyMethod) {
			if (isRawBody(userBody)) {
				// Preserve explicit raw-body headers. FormData alone uses boundary inference; a caller-supplied multipart header remains authoritative for callers managing their own boundary.
				requestOptions.body = userBody;

				const requestContentType = Transportr.#mergeHeaders(new Headers(), userHeaders, optHeaders).get(contentTypeHeaderName);

				if (requestContentType === null && headers.get(contentTypeHeaderName) === defaultContentTypeHeader) {
					headers.delete(contentTypeHeaderName);
				}
			} else {
				const instanceBody = this.#options.body;
				const body = isObject<Record<string, unknown>>(instanceBody) && isObject<Record<string, unknown>>(userBody) ? objectMerge(instanceBody, userBody) : (userBody !== undefined ? userBody : instanceBody);
				const contentType = headers.get(contentTypeHeaderName);

				requestOptions.body = (contentType !== null && contentType.includes('json') && isObject(body) ? serialize(body) : body);
			}
		} else {
			if (requestOptions.body instanceof URLSearchParams) { Transportr.#mergeSearchParams(searchParams, requestOptions.body) }

			requestOptions.body = undefined;

			// Headers were already built without Content-Type via the fast path; only need to strip when overrides reintroduced it.
			if (userHeaders !== undefined || optHeaders !== undefined) { headers.delete(contentTypeHeaderName) }
		}

		// XSRF token attachment is deferred to `#applyXsrf`, which runs once the final destination URL is known
		// (after beforeRequest hooks may have changed it) — deciding same-origin here, before the URL is resolved,
		// could attach the page's XSRF cookie to a request whose actual destination is a different origin.

		const global = requestOptions.global ?? false;
		const signalController = new SignalController({ signal: requestOptions.signal, timeout: requestOptions.timeout })
			.onAbort((event) => this.#publish({ name: RequestEvent.ABORTED, event, global }))
			.onTimeout((event) => this.#publish({ name: RequestEvent.TIMEOUT, event, global }));

		requestOptions.signal = signalController.signal;
		requestOptions.global = global;

		const operation = new RequestOperation(signalController, global, performance.now(), (finished, startTime, isGlobal) => {
			Transportr.#operations.delete(finished);
			this.#ownedOperations.delete(finished);
			Transportr.#signalControllers.delete(finished.signalController.destroy());

			if (!finished.signalController.signal.aborted) {
				const end = performance.now();
				this.#publish({ name: RequestEvent.COMPLETE, data: { timing: { start: startTime, end, duration: end - startTime } }, global: isGlobal });

				if (Transportr.#operations.size === 0) { this.#publish({ name: RequestEvent.ALL_COMPLETE, global: isGlobal }) }
			}
		});

		Transportr.#operations.add(operation);
		this.#ownedOperations.add(operation);
		Transportr.#signalControllers.add(signalController);

		try {
			this.#publish({ name: RequestEvent.CONFIGURED, data: requestOptions, global });
		} catch (cause) {
			operation.finish();
			throw cause;
		}

		const configuration = requestOptions as RequestConfiguration;

		return { signalController, operation, configuration };
	}

	/**
	 * Gets the base URL from a URL or string.
	 * @param url The URL or string to parse.
	 * @returns The base URL.
	 */
	static #getBaseUrl(url: URL | string): URL {
		if (url instanceof URL) { return url }

		if (!isString(url)) { throw new TypeError('Invalid URL') }

		return new URL(url, url.startsWith('/') ? globalThis.location.origin : undefined);
	}

	/**
	 * Creates a new URL with the given path and search parameters.
	 * Non-absolute paths are API paths prefixed by the configured base pathname; absolute and
	 * protocol-relative URLs use standard URL resolution and therefore bypass that prefix.
	 * @param source The Transportr instance supplying the base URL.
	 * @param path The path to append to the base URL.
	 * @param searchParams The search parameters to append to the URL.
	 * @returns A new URL with the given path and search parameters.
	 */
	static #createUrl(source: Transportr, path?: string, searchParams?: SearchParameters): URL {
		const requestUrl = path === undefined || path === '' ? new URL(source.#baseUrl) : Transportr.#resolvePath(source, path);

		if (searchParams) { Transportr.#mergeSearchParams(requestUrl.searchParams, searchParams) }

		return requestUrl;
	}

	/**
	 * Resolves an API path without treating the configured base URL as a security boundary.
	 * @param source The Transportr instance supplying the base URL.
	 * @param path The caller-provided path.
	 * @returns The resolved request URL.
	 */
	static #resolvePath(source: Transportr, path: string): URL {
		if (/^[a-z][a-z\d+.-]*:/i.test(path) || path.startsWith('//')) {
			return new URL(path, source.#origin);
		}

		const basePath = source.#baseUrl.pathname.endsWith('/') ? source.#baseUrl.pathname.slice(0, -1) : source.#baseUrl.pathname;

		return new URL(`${basePath}/${path.startsWith('/') ? path.slice(1) : path}`, source.#origin);
	}

	/**
	 * It generates a ResponseStatus object from an error name and a Response object.
	 * @param errorName The name of the error.
	 * @param response The Response object.
	 * @returns A ResponseStatus object.
	 */
	static #generateResponseStatusFromError(errorName?: string, { status, statusText }: Response = new Response()): ResponseStatus {
		switch (errorName) {
			case SignalErrors.ABORT: { return aborted }
			case SignalErrors.TIMEOUT: { return timedOut }
			default: { return status >= 400 ? new ResponseStatus(status, statusText) : internalServerError }
		}
	}

	/**
	 * Handles an error that occurs during a request.
	 * @param path The path of the request.
	 * @param response The Response object.
	 * @param options Additional error context including cause, entity, url, method, and timing.
	 * @param requestOptions The original request options that led to the error, used for hooks context.
	 * @returns An HttpError object.
	 */
	async #handleError(path?: string, response?: Response, { cause, entity, url, method, timing }: Omit<HttpErrorOptions, 'message'> = {}, requestOptions?: RequestOptions): Promise<HttpError> {
		const message = method && url	? `${method} ${url.href} failed${response ? ` with status ${response.status}` : ''}` : `An error has occurred with your request to: '${path}'`;
		let error = new HttpError(Transportr.#generateResponseStatusFromError(cause?.name, response), { message, cause, entity, url, method, timing });

		try {
			error = await this.#runBeforeErrorHooks(error, requestOptions?.hooks?.beforeError);
		} catch (hookCause) {
			// A failing error hook is terminal. Preserve the normalized status and request context,
			// while exposing the hook failure as the cause without re-entering the hook chain.
			error = new HttpError(new ResponseStatus(error.statusCode, error.statusText), {
				message: error.message,
				cause: Transportr.#toError(hookCause),
				entity: error.entity,
				url: error.url,
				method: error.method,
				timing: error.timing
			});
		}

		this.#publish({ name: RequestEvent.ERROR, data: error, global: requestOptions?.global ?? false });

		return error;
	}

	/**
	 * Publishes an event to the global and instance event handlers.
	 * Skips entirely when no subscribers are registered for the event to avoid event allocation and dispatch work.
	 * @param eventObject The event object to publish.
	 */
	#publish({ name, event, data, global = true }: PublishOptions): void {
		const hasGlobal = global && (Transportr.#globalSubCounts[name] ?? 0) > 0;
		const hasLocal = (this.#subCounts[name] ?? 0) > 0;

		if (!hasGlobal && !hasLocal) { return }

		// Lazily allocate the CustomEvent only when at least one subscriber exists.
		event ??= new CustomEvent(name);

		if (hasGlobal) { Transportr.#globalEventBus.publish(name, event, data) }

		if (hasLocal) { this.#eventBus.publish(name, event, data) }
	}

	/**
	 * Sets the XSRF token header on request options when the final destination is same-origin, or cross-origin
	 * sharing was explicitly opted into.
	 *
	 * "Same-origin" is decided against the actual browser page/cookie origin (`location.origin`) whenever one
	 * exists, never against the Transportr instance's configured base URL — an API base is an arbitrary
	 * destination, not the origin that scopes `document.cookie`, so it must not be treated as an alternate
	 * same-origin signal when a real page origin is available. The instance origin is used only as a best-effort
	 * fallback in non-browser (SSR/Node) environments where no page origin concept exists.
	 * @param requestOptions The mutable request options.
	 * @param url The final, fully-resolved (post-hook) target request URL.
	 * @param instanceOrigin The fallback origin of the Transportr instance, used only when no page origin exists.
	 */
	static #applyXsrf(requestOptions: RequestOptions, url: URL, instanceOrigin: string): void {
		const xsrf = requestOptions.xsrf;

		if (!xsrf || requestOptions.credentials === 'omit') { return }

		const xsrfOptions: XsrfOptions = typeof xsrf === 'object' ? xsrf : {};
		const hasPageOrigin = typeof location !== 'undefined' && location.origin && location.origin !== 'null';
		const isSameOrigin = hasPageOrigin ? url.origin === location.origin : url.origin === instanceOrigin;

		if (isSameOrigin || xsrfOptions.allowCrossOrigin === true) {
			const token = getCookieValue(xsrfOptions.cookieName ?? XSRF_COOKIE_NAME);

			if (token) {
				const headers = new Headers(requestOptions.headers);
				headers.set(xsrfOptions.headerName ?? XSRF_HEADER_NAME, token);
				requestOptions.headers = headers;
			}
		}
	}

	/**
	 * A string representation of the Transportr instance.
	 * @returns The string 'Transportr'.
	 */
	get [Symbol.toStringTag](): string {
		return 'Transportr';
	}
}

/**
 * Returns true when an unknown value is a Transportr HTTP error.
 * @param error The unknown value to inspect.
 * @returns True when the value is an HttpError.
 */
export const isHttpError = (error: unknown): error is HttpError => error instanceof HttpError;

export { safe } from './safe';
export type { ResponsePromise };

export type {
	AfterResponseHook,
	BeforeErrorHook,
	BeforeRequestHook,
	DisposableAsyncIterable,
	DisposableResponse,
	DisposableStylesheet,
	ElementAttributes,
	EventRegistration,
	HookOptions,
	HttpErrorOptions,
	Json,
	JsonArray,
	JsonObject,
	JsonPrimitive,
	ProgressEventHandler,
	RequestBody,
	RequestBodyMethod,
	RequestConfiguration,
	RequestEventDataMap,
	RequestEventHandler,
	RequestHeaders,
	RequestLifecycleEvent,
	RequestMethod,
	RequestOptions,
	RequestTiming,
	ResourceLoaderOptions,
	ResponseBody,
	ResponseHandler,
	Result,
	RetryInfo,
	RetryOptions,
	SanitizationOptions,
	SanitizationPreset,
	SearchParameters,
	ServerSentEvent,
	TransferStatus,
	TypedRequestEventHandler,
	TypedResponse,
	XsrfOptions
} from './index.js';
