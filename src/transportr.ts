import { MediaType } from '@d1g1tal/media-type';
import { Subscribr } from '@d1g1tal/subscribr';
import { EvictingCache } from 'evicting-cache';
import { HttpError } from './http-error';
import { RequestOperation } from './request-operation';
import { ResponseStatus } from './response-status';
import { SignalController } from './signal-controller.js';
import { isRequestBodyMethod, isRawBody, getCookieValue, isString, isArrayBuffer, isObject, objectMerge, serialize } from './utils';
import { handleText, handleScript, handleCss, handleJson, handleBlob, handleImage, handleBuffer, handleReadableStream, handleXml, handleHtml, getXmlHandlerForPreset, getHtmlHandlerForPreset, getHtmlFragmentHandlerForPreset, handleEventStream, handleNdjsonStream } from './response-handlers';
import { RequestCachingPolicy, RequestEvent, SignalErrors, XSRF_COOKIE_NAME, XSRF_HEADER_NAME, aborted, defaultMediaType, defaultOrigin, internalServerError, DefaultContentType, retryBackoffFactor, retryDelay, retryMethods, retryStatusCodes, timedOut } from './constants';
import type { ProgressEventHandler } from '@src/@types/core';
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
	DisposableStylesheet,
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
	Result,
	BeforeRequestHook,
	AfterResponseHook,
	BeforeErrorHook,
	SanitizationOptions,
	ContentType,
	BufferableRequestBody,
	Expand
} from '@types';

declare function fetch<R = unknown>(input: RequestInfo | URL, requestOptions?: RequestOptions): Promise<TypedResponse<R>>;

/** A handler-set for the three lifecycle phases. Used to skip empty hook loops without allocating a transient array per phase. */
type HookCount = {
	beforeRequest: number,
	afterResponse: number,
	beforeError: number
};

type StreamResponseHandler<T> = (response: Response, options: { maxRecordBytes: number }) => AsyncIterable<T>;
type RequestUnwrapOptions<Unwrap extends boolean> = Expand<RequestOptions & (Unwrap extends false ? { unwrap: false } : { unwrap?: true })>;
type RequestReturn<T, Options extends RequestOptions> = Options extends { unwrap: false } ? Result<T> : Options extends { unwrap: true } ? T : T | Result<T>;

/** Owns a resolved request configuration and the resources that manage its lifecycle. */
type RequestExecutionConfiguration = {
	signalController: SignalController,
	operation: RequestOperation,
	configuration: RequestConfiguration
};

/** Caller-supplied defaults applied to each request from a Transportr instance. */
type DefaultRequestOptions = Expand<RequestOptions & { unwrap?: never }>;

/** Stored instance defaults after header and search-parameter inputs have been normalized. */
type DefaultRequestConfiguration = Expand<DefaultRequestOptions & {
	headers: Headers,
	searchParams: URLSearchParams
}>;

/**
 * A single shared in-flight dedupe entry. `controller` drives the underlying producer fetch and is only
 * aborted when every consumer sharing this entry leaves (refCount reaches 0) before the producer settles — it is intentionally never
 * the same signal as any individual consumer's own (per-call) signal, so one consumer's cancellation never
 * settles or aborts another consumer's wait, while every consumer's cancellation still reaches the producer.
 */
type DedupeEntry = {
	promise: Promise<Response>,
	controller: AbortController,
	refCount: number,
	settled: boolean
};

/** Maximum delay accepted by browser and Node timers without silent clamping. */
const maxTimerDelay = 2_147_483_647;

/**
 * Resolves an effective sanitization policy.
 *
 * Precedence:
 * request sanitization > request sanitizePreset > instance sanitization > instance sanitizePreset > strict.
 * @param requestOptions Request-level options for the current call.
 * @param instanceOptions Instance-level default request options.
 * @returns The resolved sanitization policy.
 */
const resolveSanitizationOptions = (requestOptions: RequestOptions | undefined, instanceOptions: RequestOptions): SanitizationOptions => {
	const requestSanitization = requestOptions?.sanitization;
	const instanceSanitization = instanceOptions.sanitization;
	const allowStyles: boolean | undefined = requestSanitization?.allowStyles ?? instanceSanitization?.allowStyles;

	return {
		preset: requestOptions?.sanitization?.preset ?? requestOptions?.sanitizePreset ?? instanceSanitization?.preset ?? instanceOptions.sanitizePreset ?? 'strict',
		preserveTemplateScripts: requestSanitization?.preserveTemplateScripts ?? instanceSanitization?.preserveTemplateScripts,
		templateScriptTypes: requestSanitization?.templateScriptTypes ?? instanceSanitization?.templateScriptTypes,
		allowScripts: requestSanitization?.allowScripts ?? instanceSanitization?.allowScripts,
		allowStyles
	};
};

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
	readonly #baseUrl: URL;
	readonly #origin: string;
	readonly #options: DefaultRequestConfiguration;
	readonly #subscribr = new Subscribr();
	readonly #hooks: Required<HookOptions> = { beforeRequest: [], afterResponse: [], beforeError: [] };
	/** Aggregate count of hooks registered on this instance — zero phases are skipped without array allocation. */
	readonly #hookCount: HookCount = { beforeRequest: 0, afterResponse: 0, beforeError: 0 };
	/** Per-event subscription counts on this instance — used to skip publish() entirely when no listeners exist. */
	readonly #subCounts = generateRecord();
	static #globalSubscribr = new Subscribr();
	static #globalHooks: Required<HookOptions> = { beforeRequest: [], afterResponse: [], beforeError: [] };
	/** Aggregate count of registered global hooks — zero means we skip the entire global-hook loop. */
	static readonly #globalHookCount: HookCount = { beforeRequest: 0, afterResponse: 0, beforeError: 0 };
	/** Per-event subscription counts on the global subscribr — mirrors `subCounts` per instance. */
	static #globalSubCounts = generateRecord();
	static readonly #signalControllers = new Set<SignalController>();
	static readonly #operations = new Set<RequestOperation>();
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
	/** Cache for parsed MediaType instances to avoid re-parsing the same content-type strings */
	static readonly #mediaTypeCache = new EvictingCache<string, MediaType>(100);
	/** Cache mapping raw response Content-Type header strings to their resolved ResponseHandler (or null when no handler matches). */
	static readonly #handlerResolutionCache = new EvictingCache<string, ResponseHandler<ResponseBody> | null>(100);
	static readonly #contentTypeHandlers: Entries<ContentType, ResponseHandler<ResponseBody>> = [
		[ DefaultContentType.TEXT, handleText ],
		[ DefaultContentType.JSON, handleJson ],
		[ DefaultContentType.BIN, handleReadableStream ],
		[ DefaultContentType.HTML, handleHtml ],
		[ DefaultContentType.XML, handleXml ],
		[ DefaultContentType.PNG, handleImage ]
	];

	static {
		Transportr.#mediaTypeCache.put(defaultMediaType.toString(), defaultMediaType);
	}

	/**
	 * Create a new Transportr instance with the provided location or origin and context path.
	 *
	 * @param url The URL for {@link fetch} requests.
	 * @param options The default {@link RequestOptions} for this instance.
	 */
	constructor(url: URL | string | DefaultRequestOptions = defaultOrigin, options: DefaultRequestOptions = {}) {
		if (isObject(url)) { [ url, options ] = [ defaultOrigin, url ] }

		const { unwrap: _unwrap, ...instanceOptions } = options;

		this.#baseUrl = Transportr.#getBaseUrl(url);
		this.#origin = this.#baseUrl.origin;
		this.#options = Transportr.#createOptions(instanceOptions, Transportr.#defaultRequestOptions);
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
		headers: new Headers({ 'content-type': defaultMediaType.toString(), accept: defaultMediaType.toString() }),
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
		const registration = Transportr.#globalSubscribr.subscribe(event, handler, { context });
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
		const removed = Transportr.#globalSubscribr.unsubscribe(eventRegistration);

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
		for (const operation of this.#operations) { operation.abort() }
	}

	/** Aborts and releases all operations owned by this client instance. */
	abortAll(): void {
		for (const operation of this.#ownedOperations) { operation.abort() }
	}

	/**
	 * Executes multiple requests concurrently and resolves when all complete.
	 * @param requests An array of promises from Transportr request methods.
	 * @returns A promise resolving to an array of all results.
	 */
	static all<T extends readonly Promise<unknown>[]>(requests: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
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
	static async race<T>(requests: ReadonlyArray<(signal: AbortSignal) => Promise<T>>): Promise<T> {
		const controllers: AbortController[] = [];

		const promises = new Array<Promise<T>>(requests.length);
		for (let i = 0, length = requests.length; i < length; i++) {
			const controller = new AbortController();
			controllers.push(controller);
			promises[i] = requests[i]!(controller.signal);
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
		Transportr.#handlerResolutionCache.clear();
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
		Transportr.#handlerResolutionCache.clear();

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
		Transportr.#globalSubscribr = new Subscribr();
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
		const registration = this.#subscribr.subscribe(event, handler, { context });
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
		const removed = this.#subscribr.unsubscribe(eventRegistration);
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
	configure({ headers, searchParams, hooks, unwrap: _unwrap, ...options }: DefaultRequestOptions): this {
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
		this.#subscribr.destroy();

		for (const k in this.#subCounts) { delete this.#subCounts[k] }
	}

	/** Returns a Result tuple instead of throwing. */
	get<T extends ResponseBody = ResponseBody>(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	get<T extends ResponseBody = ResponseBody>(path: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Throws on failure and resolves to the response body when unwrapping is enabled. */
	get<T extends ResponseBody = ResponseBody>(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	/** Throws on failure and resolves to the response body when unwrapping is enabled. */
	get<T extends ResponseBody = ResponseBody>(path?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	/** Returns either a response body or a Result tuple when unwrap is dynamic. */
	get<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/** Returns either a response body or a Result tuple when unwrap is dynamic. */
	get<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/**
	 * This function returns a promise that resolves to the result of a request to the specified path with
	 * the specified options, where the method is GET.
	 *
	 * @async
	 * @param path The path to the resource you want to get.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the response of the request.
	 */
	async get<T extends ResponseBody = ResponseBody>(path?: string | RequestOptions, options?: RequestOptions): Promise<T | undefined | Result<T | undefined>> {
		return this.#get<T>(path, options);
	}

	/** Returns a Result tuple instead of throwing. */
	post<T extends ResponseBody = ResponseBody>(path: string | undefined, body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	post<T extends ResponseBody = ResponseBody>(body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Throws on failure and resolves to the response body when unwrapping is enabled. */
	post<T extends ResponseBody = ResponseBody>(path: string | undefined, body?: RequestBody, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	post<T extends ResponseBody = ResponseBody>(body: RequestBody, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	/** Returns either a response body or a Result tuple when unwrap is dynamic. */
	post<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: string | undefined, body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	post<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/**
	 * This function makes a POST request to the given path with the given body and options.
	 *
	 * @async
	 * @template T The expected response type (defaults to ResponseBody)
	 * @param path The path to the endpoint you want to call.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the response body.
	 */
	async post<T extends ResponseBody = ResponseBody>(path?: string | RequestBody, body?: RequestBody | RequestOptions, options?: RequestOptions): Promise<T | undefined | Result<T | undefined>> {
		return this.#executeBodyMethod<T>('POST', path, body, options);
	}

	/** Returns a Result tuple instead of throwing. */
	put<T extends ResponseBody = ResponseBody>(path: string | undefined, body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	put<T extends ResponseBody = ResponseBody>(body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	put<T extends ResponseBody = ResponseBody>(path: string | undefined, body?: RequestBody, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	put<T extends ResponseBody = ResponseBody>(body: RequestBody, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	put<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: string | undefined, body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	put<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/**
	 * This function returns a promise that resolves to the result of a request to the specified path with
	 * the specified options, where the method is PUT.
	 *
	 * @async
	 * @template T The expected response type (defaults to ResponseBody)
	 * @param path The path to the endpoint you want to call.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns The return value of the #request method.
	 */
	async put<T extends ResponseBody = ResponseBody>(path?: string | RequestBody, body?: RequestBody | RequestOptions, options?: RequestOptions): Promise<T | undefined | Result<T | undefined>> {
		return this.#executeBodyMethod<T>('PUT', path, body, options);
	}

	/** Returns a Result tuple instead of throwing. */
	patch<T extends ResponseBody = ResponseBody>(path: string | undefined, body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	patch<T extends ResponseBody = ResponseBody>(body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	patch<T extends ResponseBody = ResponseBody>(path: string | undefined, body?: RequestBody, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	patch<T extends ResponseBody = ResponseBody>(body: RequestBody, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	patch<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: string | undefined, body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	patch<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/**
	 * It takes a path and options, and returns a request with the method set to PATCH.
	 *
	 * @async
	 * @template T The expected response type (defaults to ResponseBody)
	 * @param path The path to the endpoint you want to hit.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the response of the request.
	 */
	async patch<T extends ResponseBody = ResponseBody>(path?: string | RequestBody, body?: RequestBody | RequestOptions, options?: RequestOptions): Promise<T | undefined | Result<T | undefined>> {
		return this.#executeBodyMethod<T>('PATCH', path, body, options);
	}

	/** Returns a Result tuple instead of throwing. */
	delete<T extends ResponseBody = ResponseBody>(path: string | undefined, body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	delete<T extends ResponseBody = ResponseBody>(body: RequestBody, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	delete<T extends ResponseBody = ResponseBody>(path?: string | RequestBody, body?: RequestBody | RequestUnwrapOptions<true>, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	delete<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: string | undefined, body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	delete<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(body: RequestBody, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/**
	 * It takes a path and options, and returns a request with the method set to DELETE.
	 *
	 * @async
	 * @param path The path to the resource you want to access.
	 * @param body The body of the request.
	 * @param options The options for the request.
	 * @returns The result of the request.
	 */
	async delete<T extends ResponseBody = ResponseBody>(path?: string | RequestBody, body?: RequestBody | RequestOptions, options?: RequestOptions): Promise<T | undefined | Result<T | undefined>> {
		return this.#executeBodyMethod<T>('DELETE', path, body, options);
	}

	/** Returns a Result tuple instead of throwing. */
	head<T extends ResponseBody = ResponseBody>(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	head<T extends ResponseBody = ResponseBody>(path: RequestUnwrapOptions<false>): Promise<Result<T | undefined>>;
	head<T extends ResponseBody = ResponseBody>(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	head<T extends ResponseBody = ResponseBody>(path?: RequestUnwrapOptions<true>): Promise<T | undefined>;
	head<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	head<T extends ResponseBody = ResponseBody, Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<T | undefined, Options>>;
	/**
	 * Returns the response headers of a request to the given path.
	 *
	 * @async
	 * @param path The path to the resource you want to access.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the response object.
	 */
	async head<T extends ResponseBody = ResponseBody>(path?: string | RequestOptions, options?: RequestOptions): Promise<T | undefined | Result<T | undefined>> {
		return this.#execute<T>(path, options, { method: 'HEAD' });
	}

	/** Returns a Result tuple instead of throwing. */
	options(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<string[] | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	options(path: RequestUnwrapOptions<false>): Promise<Result<string[] | undefined>>;
	options(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<string[] | undefined>;
	options(path?: RequestUnwrapOptions<true>): Promise<string[] | undefined>;
	options<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<string[] | undefined, Options>>;
	options<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<string[] | undefined, Options>>;
	/**
	 * It returns a promise that resolves to the allowed request methods for the given resource path.
	 *
	 * @async
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to an array of allowed request methods for this resource.
	 */
	async options(path?: string | RequestOptions, options: RequestOptions = {}): Promise<string[] | undefined | Result<string[] | undefined>> {
		if (isObject(path)) { [ path, options ] = [ undefined, path ] }

		const requestExecution = this.#processRequestOptions(options, { method: 'OPTIONS' });
		const { configuration, operation } = requestExecution;
		const { global } = configuration;
		const unwrap = configuration.unwrap !== false;
		const requestHooks = configuration.hooks;
		const startTime = performance.now();
		const resolvedPath = isString(path) ? path : undefined;

		try {
			// Run beforeRequest hooks: global → instance → per-request
			let url = Transportr.#createUrl(this, resolvedPath, configuration.searchParams);
			url = await this.#runBeforeRequestHooks(configuration, url, requestHooks?.beforeRequest);
			configuration.signal = operation.signalController.signal;

			Transportr.#applyXsrf(configuration, url, this.#origin);

			let response: Response = await this.#request(resolvedPath, requestExecution, url);

			// Run afterResponse hooks: global → instance → per-request
			response = await this.#runAfterResponseHooks(response, configuration, requestHooks?.afterResponse);
			operation.trackResponse(response);

			const allowHeader = response.headers.get('allow');
			let allowedMethods: string[] | undefined;
			if (allowHeader) {
				const parts = allowHeader.split(',');
				allowedMethods = new Array(parts.length);
				for (let i = 0, length = parts.length; i < length; i++) {
					allowedMethods[i] = parts[i]!.trim();
				}
			}

			this.#publish({ name: RequestEvent.SUCCESS, data: allowedMethods, global });

			return unwrap ? allowedMethods : [ true, allowedMethods ];
		} catch (cause) {
			const error = cause instanceof HttpError ? cause : await this.#handleError(resolvedPath, undefined, { cause: cause as Error, timing: Transportr.#snapshotTiming(startTime) }, configuration);
			if (!unwrap) { return [ false, error ] }
			throw error;
		} finally {
			operation.finish();
		}
	}

	/** Returns a Result tuple instead of throwing. */
	request<T = unknown>(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<DisposableResponse<T>>>;
	/** Returns a Result tuple instead of throwing. */
	request<T = unknown>(path: RequestUnwrapOptions<false>): Promise<Result<DisposableResponse<T>>>;
	request<T = unknown>(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<DisposableResponse<T>>;
	request<T = unknown>(path?: RequestUnwrapOptions<true>): Promise<DisposableResponse<T>>;
	request<T = unknown, Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableResponse<T>, Options>>;
	request<T = unknown, Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableResponse<T>, Options>>;
	/** Returns a safe union when the options object has an unresolved unwrap value. */
	request<T = unknown>(path: string | undefined, options: RequestOptions): Promise<DisposableResponse<T> | Result<DisposableResponse<T>>>;
	/** Returns a safe union when the options object has an unresolved unwrap value. */
	request<T = unknown>(path: RequestOptions): Promise<DisposableResponse<T> | Result<DisposableResponse<T>>>;
	/**
	 * It takes a path and options, and makes a request to the server
	 * @async
	 * @param path The path to the endpoint you want to hit.
	 * @param options The options for the request.
	 * @returns The return value of the function is the return value of the function that is passed to the `then` method of the promise returned by the `fetch` method.
	 * @throws {HttpError} If an error occurs during the request.
	 */
	async request<T = unknown>(path?: string | RequestOptions, options: RequestOptions = {}): Promise<DisposableResponse<T> | Result<DisposableResponse<T>>> {
		if (isObject(path)) { [ path, options ] = [ undefined, path ] }

		const requestExecution = this.#processRequestOptions(options, {});
		const { configuration, operation } = requestExecution;
		const { global } = configuration;
		const unwrap = configuration.unwrap !== false;
		const requestHooks = configuration.hooks;
		const startTime = performance.now();
		const resolvedPath = isString(path) ? path : undefined;

		try {
			let url = Transportr.#createUrl(this, resolvedPath, configuration.searchParams);
			url = await this.#runBeforeRequestHooks(configuration, url, requestHooks?.beforeRequest);
			configuration.signal = operation.signalController.signal;

			Transportr.#applyXsrf(configuration, url, this.#origin);

			let response = await this.#request<T>(resolvedPath, requestExecution, url);
			operation.trackResponse(response);
			response = await this.#runAfterResponseHooks(response, configuration, requestHooks?.afterResponse);
			operation.trackResponse(response);
			const ownedResponse = operation.wrapResponse(response) as DisposableResponse<T>;

			this.#publish({ name: RequestEvent.SUCCESS, data: ownedResponse, global });

			return unwrap ? ownedResponse : [ true, ownedResponse ];
		} catch (cause) {
			const error = cause instanceof HttpError ? cause : await this.#handleError(resolvedPath, undefined, { cause: cause as Error, timing: Transportr.#snapshotTiming(startTime) }, configuration);
			if (!unwrap) { return [ false, error ] as Result<DisposableResponse<T>> }
			throw error;
		} finally {
			operation.finish();
		}
	}

	/** Returns a Result tuple instead of throwing. */
	getJson(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<Json | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getJson(path: RequestUnwrapOptions<false>): Promise<Result<Json | undefined>>;
	getJson(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<Json | undefined>;
	getJson(path?: RequestUnwrapOptions<true>): Promise<Json | undefined>;
	getJson<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<Json | undefined, Options>>;
	getJson<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<Json | undefined, Options>>;
	/**
	 * It gets the JSON representation of the resource at the given path.
	 *
	 * @async
	 * @template T The expected JSON response type (defaults to JsonObject)
	 * @param path The path to the resource.
	 * @param options The options object to pass to the request.
	 * @returns A promise that resolves to the response body as a typed JSON value.
	 */
	async getJson(path?: string | RequestOptions, options?: RequestOptions): Promise<Json | undefined | Result<Json | undefined>> {
		return this.#get(path, options, { headers: { accept: `${DefaultContentType.JSON}` } }, handleJson);
	}

	/** Returns a Result tuple instead of throwing. */
	getXml(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<Document | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getXml(path: RequestUnwrapOptions<false>): Promise<Result<Document | undefined>>;
	getXml(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<Document | undefined>;
	getXml(path?: RequestUnwrapOptions<true>): Promise<Document | undefined>;
	getXml<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<Document | undefined, Options>>;
	getXml<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<Document | undefined, Options>>;
	/**
	 * It gets the XML representation of the resource at the given path.
	 *
	 * @async
	 * @param path The path to the resource you want to get.
	 * @param options The options for the request.
	 * @returns The result of the function call to #get.
	 */
	async getXml(path?: string | RequestOptions, options?: RequestOptions): Promise<Document | undefined | Result<Document | undefined>> {
		const requestOptions = isObject(path) && !isString(path) ? path : options;

		return this.#get(path, options, { headers: { accept: `${DefaultContentType.XML}` } }, getXmlHandlerForPreset(resolveSanitizationOptions(requestOptions, this.#options)));
	}

	/** Returns a Result tuple instead of throwing. */
	getHtml(path: string | undefined, options: RequestUnwrapOptions<false>, selector?: string): Promise<Result<Document | Element | null | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getHtml(path: RequestUnwrapOptions<false>): Promise<Result<Document | Element | null | undefined>>;
	getHtml(path: string | undefined, options?: RequestUnwrapOptions<true>, selector?: string): Promise<Document | Element | null | undefined>;
	getHtml(path?: RequestUnwrapOptions<true>): Promise<Document | Element | null | undefined>;
	getHtml<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }, selector?: string): Promise<RequestReturn<Document | Element | null | undefined, Options>>;
	getHtml<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<Document | Element | null | undefined, Options>>;
	/**
	 * Get the HTML content of the specified path.
	 * When a selector is provided, returns only the first matching element from the parsed document.
	 *
	 * @async
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector An optional CSS selector to extract a specific element from the parsed HTML.
	 * @returns A promise that resolves to a Document, an Element (if selector matched), or void.
	 */
	async getHtml(path?: string | RequestOptions, options?: RequestOptions, selector?: string): Promise<Document | Element | null | undefined | Result<Document | Element | null | undefined>> {
		const requestOptions = isObject(path) && !isString(path) ? path : options;
		const doc = await this.#get(path, options, { headers: { accept: `${DefaultContentType.HTML}` } }, getHtmlHandlerForPreset(resolveSanitizationOptions(requestOptions, this.#options)));

		if (Array.isArray(doc)) { return doc }

		return selector && doc ? doc.querySelector(selector) : doc;
	}

	/** Returns a Result tuple instead of throwing. */
	getHtmlFragment(path: string | undefined, options: RequestUnwrapOptions<false>, selector?: string): Promise<Result<DocumentFragment | Element | null | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getHtmlFragment(path: RequestUnwrapOptions<false>): Promise<Result<DocumentFragment | Element | null | undefined>>;
	getHtmlFragment(path: string | undefined, options?: RequestUnwrapOptions<true>, selector?: string): Promise<DocumentFragment | Element | null | undefined>;
	getHtmlFragment(path?: RequestUnwrapOptions<true>): Promise<DocumentFragment | Element | null | undefined>;
	getHtmlFragment<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }, selector?: string): Promise<RequestReturn<DocumentFragment | Element | null | undefined, Options>>;
	getHtmlFragment<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<DocumentFragment | Element | null | undefined, Options>>;
	/**
	 * It returns a promise that resolves to the HTML fragment at the given path.
	 * When a selector is provided, returns only the first matching element from the parsed fragment.
	 *
	 * @async
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector An optional CSS selector to extract a specific element from the parsed fragment.
	 * @returns A promise that resolves to a DocumentFragment, an Element (if selector matched), or void.
	 */
	async getHtmlFragment(path?: string | RequestOptions, options?: RequestOptions, selector?: string): Promise<DocumentFragment | Element | null | undefined | Result<DocumentFragment | Element | null | undefined>> {
		const requestOptions = isObject(path) && !isString(path) ? path : options;
		const fragment = await this.#get(path, options, { headers: { accept: `${DefaultContentType.HTML}` } }, getHtmlFragmentHandlerForPreset(resolveSanitizationOptions(requestOptions, this.#options)));

		if (Array.isArray(fragment)) { return fragment }

		return selector && fragment ? fragment.querySelector(selector) : fragment;
	}

	/** Returns a Result tuple instead of throwing. */
	getScript(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<void>>;
	/** Returns a Result tuple instead of throwing. */
	getScript(path: RequestUnwrapOptions<false>): Promise<Result<void>>;
	getScript(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<void>;
	getScript(path?: RequestUnwrapOptions<true>): Promise<void>;
	getScript<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<void, Options>>;
	getScript<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<void, Options>>;
	/**
	 * It gets a script from the server, and appends the script to the Document HTMLHeadElement
	 * @param path The path to the script.
	 * @param options The options for the request.
	 * @returns A promise that resolves to void.
	 */
	async getScript(path?: string | RequestOptions, options?: RequestOptions): Promise<void | Result<void>> {
		return this.#get(path, options, { headers: { accept: `${DefaultContentType.JAVA_SCRIPT}` } }, handleScript);
	}

	/** Returns a Result tuple instead of throwing. */
	getStylesheet(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<DisposableStylesheet | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getStylesheet(path: RequestUnwrapOptions<false>): Promise<Result<DisposableStylesheet | undefined>>;
	getStylesheet(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<DisposableStylesheet | undefined>;
	getStylesheet(path?: RequestUnwrapOptions<true>): Promise<DisposableStylesheet | undefined>;
	getStylesheet<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableStylesheet | undefined, Options>>;
	getStylesheet<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableStylesheet | undefined, Options>>;
	/**
	 * Gets a stylesheet from the server and applies it via a Blob URL.
	 * The stylesheet stays applied until its `dispose()` method removes it and revokes the URL.
	 * @param path The path to the stylesheet.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the applied stylesheet.
	 */
	async getStylesheet(path?: string | RequestOptions, options?: RequestOptions): Promise<DisposableStylesheet | undefined | Result<DisposableStylesheet | undefined>> {
		return this.#get<DisposableStylesheet>(path, options, { headers: { accept: `${DefaultContentType.CSS}` } }, handleCss);
	}

	/** Returns a Result tuple instead of throwing. */
	getBlob(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<Blob | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getBlob(path: RequestUnwrapOptions<false>): Promise<Result<Blob | undefined>>;
	getBlob(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<Blob | undefined>;
	getBlob(path?: RequestUnwrapOptions<true>): Promise<Blob | undefined>;
	getBlob<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<Blob | undefined, Options>>;
	getBlob<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<Blob | undefined, Options>>;
	/**
	 * It returns a blob from the specified path.
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to a Blob or void.
	 */
	async getBlob(path?: string | RequestOptions, options?: RequestOptions): Promise<Blob | undefined | Result<Blob | undefined>> {
		return this.#get(path, options, { headers: { accept: 'application/octet-stream' } }, handleBlob);
	}

	/** Returns a Result tuple instead of throwing. */
	getImage(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<HTMLImageElement | undefined>>;
	getImage(path: RequestUnwrapOptions<false>): Promise<Result<HTMLImageElement | undefined>>;
	getImage(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<HTMLImageElement | undefined>;
	getImage(path?: RequestUnwrapOptions<true>): Promise<HTMLImageElement | undefined>;
	getImage<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<HTMLImageElement | undefined, Options>>;
	getImage<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<HTMLImageElement | undefined, Options>>;
	/**
	 * It returns a promise that resolves to an `HTMLImageElement`.
	 * The object URL created to load the image is automatically revoked to prevent memory leaks.
	 * Works in both browser and Node.js (via JSDOM) environments.
	 * @param path The path to the image.
	 * @param options The options for the request.
	 * @returns A promise that resolves to an `HTMLImageElement` or `void`.
	 */
	async getImage(path?: string | RequestOptions, options?: RequestOptions): Promise<HTMLImageElement | undefined | Result<HTMLImageElement | undefined>> {
		return this.#get(path, options, { headers: { accept: 'image/*' } }, handleImage);
	}

	/** Returns a Result tuple instead of throwing. */
	getBuffer(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<ArrayBuffer | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getBuffer(path: RequestUnwrapOptions<false>): Promise<Result<ArrayBuffer | undefined>>;
	getBuffer(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<ArrayBuffer | undefined>;
	getBuffer(path?: RequestUnwrapOptions<true>): Promise<ArrayBuffer | undefined>;
	getBuffer<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<ArrayBuffer | undefined, Options>>;
	getBuffer<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<ArrayBuffer | undefined, Options>>;
	/**
	 * It gets a buffer from the specified path
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to an ArrayBuffer or void.
	 */
	async getBuffer(path?: string | RequestOptions, options?: RequestOptions): Promise<ArrayBuffer | undefined | Result<ArrayBuffer | undefined>> {
		return this.#get(path, options, { headers: { accept: 'application/octet-stream' } }, handleBuffer);
	}

	/** Returns a Result tuple instead of throwing. */
	getStream(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<ReadableStream<Uint8Array> | null | undefined>>;
	/** Returns a Result tuple instead of throwing. */
	getStream(path: RequestUnwrapOptions<false>): Promise<Result<ReadableStream<Uint8Array> | null | undefined>>;
	getStream(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<ReadableStream<Uint8Array> | null | undefined>;
	getStream(path?: RequestUnwrapOptions<true>): Promise<ReadableStream<Uint8Array> | null | undefined>;
	getStream<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<ReadableStream<Uint8Array> | null | undefined, Options>>;
	getStream<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<ReadableStream<Uint8Array> | null | undefined, Options>>;
	/**
	 * It returns a readable stream of the response body from the specified path.
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @returns A promise that resolves to a ReadableStream, null, or void.
	 */
	async getStream(path?: string | RequestOptions, options?: RequestOptions): Promise<ReadableStream<Uint8Array> | null | undefined | Result<ReadableStream<Uint8Array> | null | undefined>> {
		return this.#get(path, options, { headers: { accept: 'application/octet-stream' } }, handleReadableStream);
	}

	/** Returns a Result tuple instead of throwing. */
	getEventStream(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<DisposableAsyncIterable<ServerSentEvent>>>;
	/** Returns a Result tuple instead of throwing. */
	getEventStream(path: RequestUnwrapOptions<false>): Promise<Result<DisposableAsyncIterable<ServerSentEvent>>>;
	getEventStream(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<DisposableAsyncIterable<ServerSentEvent>>;
	getEventStream(path?: RequestUnwrapOptions<true>): Promise<DisposableAsyncIterable<ServerSentEvent>>;
	getEventStream<Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableAsyncIterable<ServerSentEvent>, Options>>;
	getEventStream<Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableAsyncIterable<ServerSentEvent>, Options>>;
	/**
	 * Opens a Server-Sent Events stream and returns an AsyncIterable of typed events.
	 * Follows the EventStream specification for parsing event, data, id, and retry fields.
	 * Iteration ends when the server closes the stream or the request is aborted.
	 *
	 * @async
	 * @param path The path to the SSE endpoint.
	 * @param options The options for the request.
	 * @returns An AsyncIterable of parsed ServerSentEvent objects.
	 * @example
	 * ```typescript
	 * for await (const event of api.getEventStream('/chat/completions', { body: { prompt } })) {
	 *   console.log(event.event, event.data);
	 * }
	 * ```
	 */
	async getEventStream(path?: string | RequestOptions, options?: RequestOptions): Promise<DisposableAsyncIterable<ServerSentEvent> | Result<DisposableAsyncIterable<ServerSentEvent>>> {
		const requestOptions = isObject(path) ? path : options;
		return this.#getParsedStream(path, options, { method: requestOptions?.body ? 'POST' : 'GET', headers: { accept: `${DefaultContentType.EVENT_STREAM}` } }, handleEventStream);
	}

	/** Returns a Result tuple instead of throwing. */
	getJsonStream<T = Json>(path: string | undefined, options: RequestUnwrapOptions<false>): Promise<Result<DisposableAsyncIterable<T>>>;
	/** Returns a Result tuple instead of throwing. */
	getJsonStream<T = Json>(path: RequestUnwrapOptions<false>): Promise<Result<DisposableAsyncIterable<T>>>;
	getJsonStream<T = Json>(path: string | undefined, options?: RequestUnwrapOptions<true>): Promise<DisposableAsyncIterable<T>>;
	getJsonStream<T = Json>(path?: RequestUnwrapOptions<true>): Promise<DisposableAsyncIterable<T>>;
	getJsonStream<T = Json, Options extends RequestOptions = RequestOptions>(path: string | undefined, options: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableAsyncIterable<T>, Options>>;
	getJsonStream<T = Json, Options extends RequestOptions = RequestOptions>(path: Options & { unwrap: boolean }): Promise<RequestReturn<DisposableAsyncIterable<T>, Options>>;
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
	 * for await (const user of api.getJsonStream<User>('/users/export')) {
	 *   processUser(user);
	 * }
	 * ```
	 */
	async getJsonStream<T = Json>(path?: string | RequestOptions, options?: RequestOptions): Promise<DisposableAsyncIterable<T> | Result<DisposableAsyncIterable<T>>> {
		return this.#getParsedStream(path, options, { method: 'GET', headers: { accept: `${DefaultContentType.NDJSON}` } }, handleNdjsonStream<T>);
	}

	/**
	 * Opens a stream request, applies lifecycle hooks, and parses its successful response.
	 * @param path The path to the streaming endpoint.
	 * @param options The request options.
	 * @param streamOptions Method-specific request defaults.
	 * @param responseHandler Parses the final response into an async iterable.
	 * @returns The parsed stream or a Result tuple when unwrapping is disabled.
	 */
	async #getParsedStream<T>(path: string | RequestOptions | undefined, options: RequestOptions | undefined, streamOptions: RequestOptions, responseHandler: StreamResponseHandler<T>): Promise<DisposableAsyncIterable<T> | Result<DisposableAsyncIterable<T>>> {
		if (isObject(path)) { [ path, options ] = [ undefined, path ] }

		let requestExecution: RequestExecutionConfiguration | undefined;
		let requestConfiguration = options ?? {};
		let operation: RequestOperation | undefined;
		let global: boolean;
		let unwrap = requestConfiguration.unwrap !== false;
		const startTime = performance.now();
		const resolvedPath = isString(path) ? path : undefined;

		try {
			requestExecution = this.#processRequestOptions(requestConfiguration, streamOptions);
			({ configuration: requestConfiguration, operation } = requestExecution);
			global = requestExecution.configuration.global;
			unwrap = requestConfiguration.unwrap !== false;
			const { beforeRequest, afterResponse } = requestConfiguration.hooks ?? {};
			let url = Transportr.#createUrl(this, resolvedPath, requestConfiguration.searchParams);
			url = await this.#runBeforeRequestHooks(requestConfiguration, url, beforeRequest);
			requestConfiguration.signal = operation.signalController.signal;

			Transportr.#applyXsrf(requestConfiguration, url, this.#origin);

			let response: Response = await this.#request(resolvedPath, requestExecution, url);
			operation.trackResponse(response);
			response = await this.#runAfterResponseHooks(response, requestConfiguration, afterResponse);
			operation.trackResponse(response);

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

			const stream = responseHandler(response, { maxRecordBytes: requestConfiguration.maxStreamRecordBytes! });

			const wrappedStream: DisposableAsyncIterable<T> = {
				dispose: () => { operation!.abort() },
				/** @yields {T} Parsed items from the stream. */
				async *[Symbol.asyncIterator]() {
					try {
						for await (const item of stream) {
							yield item;
						}
					} finally {
						operation!.finish();
					}
				}
			};

			return unwrap ? wrappedStream : [ true, wrappedStream ];
		} catch (cause) {
			operation?.finish();
			const error = requestExecution === undefined
				? Transportr.#toError(cause)
				: cause instanceof HttpError
					? cause
					: await this.#handleError(resolvedPath, undefined, { cause: Transportr.#toError(cause), timing: Transportr.#snapshotTiming(startTime) }, requestConfiguration);
			if (!unwrap) { return [ false, error ] }
			throw error;
		}
	}

	/**
	 * Handles a GET request.
	 * @async
	 * @param path The path to the resource.
	 * @param userOptions The user options for the request.
	 * @param options The options for the request.
	 * @param responseHandler The response handler for the request.
	 * @returns A promise that resolves to the response body or void.
	 */
	async #get<T extends ResponseBody>(path?: string | RequestOptions, userOptions?: RequestOptions, options: RequestOptions = {}, responseHandler?: ResponseHandler<T>): Promise<T | undefined | Result<T | undefined>> {
		options.method = 'GET';
		options.body = undefined;

		return this.#execute<T>(path, userOptions, options, responseHandler);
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

			const response = await new Promise<Response>((resolve, reject) => {
				const onAbort = (): void => { reject(Transportr.#toAbortError(consumerSignal.reason)) };
				consumerSignal.addEventListener('abort', onAbort, { once: true });
				entry.promise.then(
					(value) => { consumerSignal.removeEventListener('abort', onAbort); resolve(value) },
					(error: unknown) => { consumerSignal.removeEventListener('abort', onAbort); reject(error instanceof Error ? error : Transportr.#toAbortError(error)) }
				);
			});

			return Transportr.#wrapDownloadProgress(response.clone(), onDownloadProgress);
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
							const bytes = new Uint8Array(maxBytes);
							let bytesRead = 0;
							while (bytesRead < maxBytes) {
								const { done, value } = await reader.read();
								if (done || !value) { break }
								const length = Math.min(value.byteLength, maxBytes - bytesRead);
								bytes.set(value.subarray(0, length), bytesRead);
								bytesRead += length;
							}
							entity = Transportr.#decodeUtf8Prefix(bytes.subarray(0, bytesRead));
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

		while (continuationBytes < length && (bytes[length - continuationBytes - 1]! & 0xc0) === 0x80) { continuationBytes++ }

		const leadIndex = length - continuationBytes - 1;
		if (leadIndex >= 0) {
			const lead = bytes[leadIndex]!;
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
	 * Shared implementation for body-accepting HTTP methods (POST, PUT, PATCH, DELETE).
	 * @param method The HTTP method to use.
	 * @param path The request path, or the request body when called without a path.
	 * @param body The request body, or options when called without a path.
	 * @param options Additional request options.
	 * @param responseHandler Optional response handler override.
	 * @returns A promise that resolves to the response body.
	 */
	#executeBodyMethod<T extends ResponseBody>(method: RequestBodyMethod, path: string | RequestBody | undefined, body?: RequestBody | RequestOptions, options?: RequestOptions, responseHandler?: ResponseHandler<NoInfer<T>>): Promise<T | undefined | Result<T | undefined>> {
		const [ resolvedPath, resolvedBody, resolvedOptions ] = isString(path) ? [ path, body as RequestBody, options ] : [ undefined, path, body as RequestOptions ];

		// Important: do NOT mutate `resolvedOptions` here — callers may reuse the same options reference across requests.
		// Build a fresh options object that overlays method/body via Object.assign on a new target (one allocation).
		const merged = resolvedOptions !== undefined ? Object.assign({}, resolvedOptions, { body: resolvedBody, method }) : { body: resolvedBody, method } satisfies RequestOptions;

		return this.#execute<T>(resolvedPath, merged, {}, responseHandler);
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

		for (let i = 0, length = globalHooks.length; i < length; i++) {
			const result = await globalHooks[i]!(requestOptions, url);
			if (result) { Object.assign(requestOptions, result); if (result.searchParams !== undefined) { Transportr.#mergeSearchParams(url.searchParams, result.searchParams) } }
		}

		for (let i = 0, length = instanceHooks.length; i < length; i++) {
			const result = await instanceHooks[i]!(requestOptions, url);
			if (result) { Object.assign(requestOptions, result); if (result.searchParams !== undefined) { Transportr.#mergeSearchParams(url.searchParams, result.searchParams) } }
		}

		for (let i = 0; i < perRequestLength; i++) {
			const result = await perRequest![i]!(requestOptions, url);
			if (result) { Object.assign(requestOptions, result); if (result.searchParams !== undefined) { Transportr.#mergeSearchParams(url.searchParams, result.searchParams) } }
		}

		return url;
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

		for (let i = 0, length = globalHooks.length; i < length; i++) {
			const result = await globalHooks[i]!(response, requestOptions);
			if (result) { response = result }
		}

		for (let i = 0, length = instanceHooks.length; i < length; i++) {
			const result = await instanceHooks[i]!(response, requestOptions);
			if (result) { response = result }
		}

		for (let i = 0; i < perRequestLength; i++) {
			const result = await perRequest![i]!(response, requestOptions);
			if (result) { response = result }
		}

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

		for (let i = 0, length = globalHooks.length; i < length; i++) {
			const result = await globalHooks[i]!(error);
			if (result instanceof HttpError) { error = result }
		}

		for (let i = 0, length = instanceHooks.length; i < length; i++) {
			const result = await instanceHooks[i]!(error);
			if (result instanceof HttpError) { error = result }
		}

		for (let i = 0; i < perRequestLength; i++) {
			const result = await perRequest![i]!(error);
			if (result instanceof HttpError) { error = result }
		}

		return error;
	}

	/**
	 * It returns a response handler based on the content type of the response.
	 * @param path The path to the resource.
	 * @param userOptions The user options for the request.
	 * @param options The options for the request.
	 * @param responseHandler The response handler for the request.
	 * @returns A response handler function.
	 */
	async #execute<T extends ResponseBody>(path?: string | RequestOptions, userOptions: RequestOptions = {}, options: RequestOptions = {}, responseHandler?: ResponseHandler<NoInfer<T>>): Promise<T | undefined | Result<T | undefined>> {
		if (isObject(path)) { [ path, userOptions ] = [ undefined, path ] }

		let requestExecution: RequestExecutionConfiguration | undefined;
		let requestConfiguration = userOptions;
		let operation: RequestOperation | undefined;
		let global: boolean;
		let unwrap = userOptions.unwrap !== false;
		const startTime = performance.now();
		const resolvedPath = isString(path) ? path : undefined;

		try {
			requestExecution = this.#processRequestOptions(userOptions, options);
			({ configuration: requestConfiguration, operation } = requestExecution);
			global = requestExecution.configuration.global;
			unwrap = requestConfiguration.unwrap !== false;
			const requestHooks = requestConfiguration.hooks;
			let url = Transportr.#createUrl(this, resolvedPath, requestConfiguration.searchParams);
			url = await this.#runBeforeRequestHooks(requestConfiguration, url, requestHooks?.beforeRequest);
			requestConfiguration.signal = operation.signalController.signal;

			Transportr.#applyXsrf(requestConfiguration, url, this.#origin);

			let response = await this.#request<T>(resolvedPath, requestExecution, url);
			operation.trackResponse(response);
			response = await this.#runAfterResponseHooks(response, requestConfiguration, requestHooks?.afterResponse);
			operation.trackResponse(response);

			try {
				let handler: ResponseHandler<ResponseBody> | undefined = responseHandler;
				if (!handler && response.status !== 204 && response.status !== 205) {
					handler = this.#getResponseHandler(response.headers.get('content-type'));
				}

				if (!handler) { await Transportr.#cancelResponseBody(response) }
				// Content-type auto-dispatch cannot prove the caller-chosen T, so the result type is a caller assertion until v6.
				const data = await handler?.(response, { ...requestConfiguration.elementAttributes, signal: requestConfiguration.signal }) as T | undefined;

				this.#publish({ name: RequestEvent.SUCCESS, data, global });

				return unwrap ? data : [ true, data ];
			} catch (cause) {
				throw await this.#handleError(resolvedPath, response, { cause: cause as Error, timing: Transportr.#snapshotTiming(startTime) }, requestConfiguration);
			}
		} catch (cause) {
			const error = requestExecution === undefined ? Transportr.#toError(cause) : cause instanceof HttpError ? cause : await this.#handleError(resolvedPath, undefined, { cause: Transportr.#toError(cause), timing: Transportr.#snapshotTiming(startTime) }, requestConfiguration);
			if (!unwrap) { return [ false, error ] }
			throw error;
		} finally {
			operation?.finish();
		}
	}

	/**
	 * Converts an unknown thrown value into the Error shape used by Result failures.
	 * @param cause The value thrown by the request setup or execution path.
	 * @returns An Error instance suitable for a Result failure.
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

				if (requestContentType === null && headers.get(contentTypeHeaderName) === defaultMediaType.toString()) {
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
	 * Parses a content-type string into a MediaType instance with caching.
	 * This method caches parsed MediaType instances to avoid re-parsing the same content-type strings,
	 * which significantly improves performance for repeated requests with the same content types.
	 * @param contentType The content-type string to parse.
	 * @returns The parsed MediaType instance, or undefined if parsing fails.
	 */
	static #getOrParseMediaType(contentType: string | null): MediaType | undefined {
		if (contentType === null) { return }

		// Check the predefined mediaTypes map first (fastest lookup) or the cache
		const cached = Transportr.#mediaTypeCache.get(contentType);

		if (cached !== null) { return cached }

		// Parse and cache the new MediaType
		const mediaType = MediaType.parse(contentType) ?? undefined;

		if (mediaType !== undefined) {
			Transportr.#mediaTypeCache.put(contentType, mediaType);
		}

		return mediaType;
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
	 * Skips entirely when no subscribers are registered for the event — the common case in production —
	 * which avoids both the CustomEvent allocation and the validateEventName/forEach overhead inside Subscribr.
	 * @param eventObject The event object to publish.
	 */
	#publish({ name, event, data, global = true }: PublishOptions): void {
		const hasGlobal = global && (Transportr.#globalSubCounts[name] ?? 0) > 0;
		const hasLocal = (this.#subCounts[name] ?? 0) > 0;

		if (!hasGlobal && !hasLocal) { return }

		// Lazily allocate the CustomEvent only when at least one subscriber exists.
		event ??= new CustomEvent(name);
		const publishOptions = { event, data };

		if (hasGlobal) { Transportr.#globalSubscribr.publish(name, publishOptions) }

		if (hasLocal) { this.#subscribr.publish(name, publishOptions) }
	}

	/**
	 * Sets an entry into the handler resolution cache, bounding the cache size to prevent unbounded growth.
	 * @param contentType The raw Content-Type string.
	 * @param handler The resolved response handler or null if unhandled.
	 * @returns The handler that was set in the cache.
	 */
	static #cacheResponseHandler<T extends ResponseBody>(contentType: string, handler: ResponseHandler<T> | null): ResponseHandler<T> | undefined {
		Transportr.#handlerResolutionCache.put(contentType, handler);

		return handler ?? undefined;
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
	 * It returns a response handler based on the content type of the response.
	 * @param contentType The content type of the response.
	 * @returns A response handler function.
	 */
	#getResponseHandler(contentType?: string | null): ResponseHandler | undefined {
		if (!contentType) { return }

		// Fast path: result already resolved for this exact Content-Type string.
		if (Transportr.#handlerResolutionCache.has(contentType)) { return Transportr.#handlerResolutionCache.get(contentType) ?? undefined }

		const mediaType = Transportr.#getOrParseMediaType(contentType);
		if (!mediaType) { return Transportr.#cacheResponseHandler(contentType, null) }

		for (const [ contentTypeKey, responseHandler ] of Transportr.#contentTypeHandlers) {
			if (mediaType.matches(contentTypeKey)) { return Transportr.#cacheResponseHandler(contentType, responseHandler) }
		}

		// Structured syntax suffix fallback for types like application/*+json and application/*+xml.
		const subtype = mediaType.subtype;

		switch (true) {
			case subtype.endsWith('+json'): { return Transportr.#cacheResponseHandler(contentType, handleJson) }
			case subtype.endsWith('+xml'): { return Transportr.#cacheResponseHandler(contentType, handleXml) }
			case mediaType.type === 'text': { return Transportr.#cacheResponseHandler(contentType, handleText) }
			default: { return Transportr.#cacheResponseHandler(contentType, null) }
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
} from '@types';
