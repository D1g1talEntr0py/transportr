import { RequestHeader } from './request-header.js';
import type { ResponseStatus } from './response-status.js';
import type { ContentType } from './content-type.js';
import type { HttpError } from './http-error.js';
import type { HttpErrorOptions, Json, JsonPrimitive, JsonArray, JsonObject, JsonValue, JsonString, ResponseBody, RequestTiming, ServerSentEvent, TransferStatus, ProgressEventHandler, Result, RetryInfo } from './core.js';

type Expand<T> = T extends infer U ? { [K in keyof U]: U[K] } : never;

interface TypedResponse<T> extends Response {
	json: () => Promise<T>;
}

/** A raw response whose caller can explicitly release its body ownership. */
interface DisposableResponse<T> extends TypedResponse<T> {
	dispose: VoidFunction;
}

/** A parsed stream whose caller can explicitly release an un-started or active stream. */
type DisposableAsyncIterable<T> = AsyncIterable<T> & { dispose: VoidFunction };

type RequestBody<T = Uint8Array> = Exclude<BodyInit, ReadableStream> | JsonObject | ReadableStream<T>;
type BufferableRequestBody = Exclude<RequestBody, FormData | ReadableStream | URLSearchParams>;
type TypedArray = Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array | BigInt64Array | BigUint64Array;
type RequestMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' | 'HEAD' | 'OPTIONS' | 'CONNECT' | 'TRACE';
type RequestBodyMethod = Extract<RequestMethod, 'POST' | 'PUT' | 'PATCH' | 'DELETE'>;
type RequestNoBodyMethod = Exclude<RequestMethod, RequestBodyMethod>;
type RequestHeaders = Headers | [string, string][] | Expand<TypedHeaders & { [headerName: string]: string; }>;
type SearchParameters = string | string[][] | Record<string, string | number | boolean | undefined> | URLSearchParams | undefined;
type AuthorizationScheme = 'Basic' | 'Bearer' | 'Digest' | 'HOBA' | 'Mutual' | 'Negotiate' | 'OAuth' | 'SCRAM-SHA-1' | 'SCRAM-SHA-256' | 'vapid';
/** Trusted fetch-related attributes applied to the element a DOM loader injects (`<script>`, `<link>` or `<img>`). */
type ElementAttributes = {
	/** CSP nonce copied to the transient script or stylesheet element. */
	nonce?: string,
	/** Subresource Integrity metadata copied to the transient resource element. */
	integrity?: string,
	/** Cross-origin mode for the resource element. */
	crossOrigin?: HTMLImageElement['crossOrigin'],
	/** Referrer policy for the resource element. */
	referrerPolicy?: HTMLScriptElement['referrerPolicy']
};
/** Optional cancellation and trusted element attributes for explicit DOM loaders. */
type ResourceLoaderOptions = ElementAttributes & {
	/** Settles the loader with an AbortError when aborted. */
	signal?: AbortSignal
};
/** An applied stylesheet whose caller removes it and releases its object URL via `dispose()`. */
type DisposableStylesheet = HTMLLinkElement & { dispose: VoidFunction };
/**
 * Decodes a response into a value. The optional `accept` metadata is sent as the request `Accept` header
 * when the handler is selected with `ResponsePromise.as()`.
 */
type ResponseHandler<T = unknown> = ((response: Response, options?: ResourceLoaderOptions) => Promise<T>) & { readonly accept?: string };
type RequestLifecycleEvent = keyof RequestEventDataMap;
type RequestEventHandler = (event: Event, data: unknown) => void;
type Entries<K, V> = Array<[K, V]>;
type ReadOnlyEntries<K, V> = ReadonlyArray<[K, V]>;

type AbortSignalEvent = Expand<Omit<Event, 'target'> & { readonly target: AbortSignal | null }>;

type AbortEvent = CustomEvent<{ cause: 'AbortError' }>;
type TimeoutEvent = CustomEvent<{ cause: 'TimeoutError' }>;

type AbortOptions = {
	signal?: AbortSignal | null,
	timeout?: number
};

type TypedHeaders = {
	[RequestHeader.AUTHORIZATION]?: `${AuthorizationScheme} ${string}` | AuthorizationScheme;
	[RequestHeader.ACCEPT]?: ContentType;
	[RequestHeader.CONTENT_TYPE]?: ContentType;
};

type EventRegistration = {
	eventName: string,
	contextEventHandler: {
		dispatch: (event: Event, data?: unknown) => void
	}
};
type SanitizationPreset = 'strict' | 'balanced' | 'relaxed' | 'bypass';
type SanitizationOptions = {
	preset?: SanitizationPreset;
	preserveTemplateScripts?: boolean;
	templateScriptTypes?: string[];
	/**
	 * Preserves stylesheet markup such as <link rel="stylesheet"> tags, <style> tags, and inline
	 * style attributes.
	 *
	 * **Security Warning:** This preserves raw CSS. It does not sanitize CSS inside `<style>` tags
	 * or CSS declarations inside inline `style` attributes.
	 */
	allowStyles?: boolean;
	/**
	 * Preserves JavaScript constructs while keeping non-JS sanitization active. This includes
	 * executable `<script>` elements, inline event-handler attributes (for example `onclick`),
	 * and `javascript:` URL attributes.
	 *
	 * **Security Warning:** Any preserved JavaScript executes as-is when injected into the DOM.
	 * Enable this only for trusted content. Defaults to false.
	 */
	allowScripts?: boolean;
};
type SanitizationConfiguration = Required<SanitizationOptions>;

type RequestMethodOptions =
	| { method?: RequestBodyMethod; body?: RequestBody }
	| { method: RequestNoBodyMethod; body?: never };

type RequestOptions = Expand<{
	searchParams?: SearchParameters;
	timeout?: number;
	global?: boolean;
	/** Custom fetch implementation to use for this request (e.g. for SSR frameworks or testing). */
	fetch?: typeof globalThis.fetch;
	/** Lifecycle hooks for this request. Instance and global hooks run first, then per-request hooks. */
	hooks?: HookOptions;
	/** Retry configuration. A number sets the retry limit; an object provides fine-grained control. */
	retry?: number | RetryOptions;
	/** When true, identical in-flight GET/HEAD requests share a single fetch. Defaults to false. */
	dedupe?: boolean;
	/** XSRF/CSRF protection. When set (or true), reads a cookie and sets a request header. */
	xsrf?: boolean | XsrfOptions;
	/** Callback invoked with download progress information. Only works when the response has a body stream. */
	onDownloadProgress?: ProgressEventHandler;
	/** Callback invoked with upload progress as the request body is sent. Requires ReadableStream request body support. */
	onUploadProgress?: ProgressEventHandler;
	/** When false, the response body is not read into `HttpError.entity`. Defaults to true. */
	captureErrorBody?: boolean;
	/** Maximum UTF-8 byte prefix captured in `HttpError.entity`. Defaults to 65536; zero captures no bytes. */
	maxErrorBodyBytes?: number;
	/** Maximum UTF-8 byte length of one SSE event or NDJSON record. Defaults to 1048576; zero rejects any non-empty record. */
	maxStreamRecordBytes?: number;
	/** Trusted attributes applied to the element injected by `getScript()`, `getStylesheet()` or `getImage()`. */
	elementAttributes?: ElementAttributes;
	/**
	 * User-friendly sanitization preset for HTML/XML/fragment responses.
	 * - strict: default DOMPurify behavior
	 * - balanced: standard DOMPurify with conservative compatibility options
	 * - relaxed: more permissive DOMPurify options for legacy-compatible markup
	 * - bypass: skip DOMPurify entirely (trusted content only)
	 */
	sanitizePreset?: SanitizationPreset;
	/**
	 * Advanced sanitization policy for HTML/XML/fragment responses.
	 * Use this to preserve inert template scripts while keeping sanitization enabled.
	 */
	sanitization?: SanitizationOptions;
} & Omit<RequestInit, 'body' | 'method' | 'headers'> & { headers?: RequestHeaders } & RequestMethodOptions>;

/** Request options with the fields initialized by request processing. */
type RequestConfiguration<Options extends RequestOptions = RequestOptions> = Options extends RequestOptions ? Expand<Omit<Options, 'headers' | 'searchParams' | 'signal' | 'global'> & {
	headers: Headers;
	searchParams: URLSearchParams;
	signal: AbortSignal;
	global: boolean;
}> : never;

/** Configuration for retry behavior on failed requests. */
type RetryOptions = {
	/** Maximum number of retry attempts. Must be a finite non-negative safe integer. Defaults to 0 (no retries). */
	limit?: number;
	/** HTTP status codes that trigger a retry. Defaults to [408, 413, 429, 500, 502, 503, 504]. */
	statusCodes?: number[];
	/** HTTP methods allowed to retry. Defaults to ['GET', 'PUT', 'HEAD', 'DELETE', 'OPTIONS']. */
	methods?: RequestMethod[];
	/** Finite non-negative delay in ms before the first retry, or a function receiving the attempt number (1-based) returning ms. Numeric delays cannot exceed the platform timer range. Defaults to 300. */
	delay?: number | ((attempt: number) => number);
	/** Finite non-negative multiplier applied to delay after each retry. Computed overflow stops retrying rather than scheduling a clamped timer. Defaults to 2. */
	backoffFactor?: number;
};

/** Configuration for XSRF/CSRF token handling. */
type XsrfOptions = {
	cookieName?: string;
	/** The request header name to set the token on. Defaults to 'X-XSRF-TOKEN'. */
	headerName?: string;
	/** Whether to attach the XSRF token to cross-origin requests. Defaults to false. */
	allowCrossOrigin?: boolean;
};
type BeforeRequestHook = (options: RequestOptions, url: URL) => RequestOptions | void | Promise<RequestOptions | void>;
/** Hook called after each successful response. Can modify or replace the response. */
type AfterResponseHook = (response: Response, options: RequestOptions) => Response | void | Promise<Response | void>;
/** Hook called before an error is thrown. Can transform the error. */
type BeforeErrorHook = (error: HttpError) => HttpError | void | Promise<HttpError | void>;

/** Configuration for request lifecycle hooks. */
type HookOptions = {
	beforeRequest?: BeforeRequestHook[];
	afterResponse?: AfterResponseHook[];
	beforeError?: BeforeErrorHook[];
};

/** Fully resolved retry configuration with all defaults applied. */
type RetryConfiguration = Required<RetryOptions>;

/** Maps request event names to their typed data payloads. */
type RequestEventDataMap = {
	configured: RequestConfiguration;
	success: unknown;
	error: HttpError;
	aborted: undefined;
	timeout: undefined;
	retry: RetryInfo;
	complete: { timing: RequestTiming };
	'all-complete': undefined;
};

/** A typed event handler where the data parameter matches the event name. */
type TypedRequestEventHandler<E extends keyof RequestEventDataMap> = (event: Event, data: RequestEventDataMap[E]) => void;

/** Options for the internal publish helper. */
type PublishOptions = { name: string; event?: Event; data?: unknown; global?: boolean };

export type {
	Json,
	JsonString,
	JsonPrimitive,
	JsonArray,
	JsonObject,
	JsonValue,
	Expand,
	AbortEvent,
	TimeoutEvent,
	AbortSignalEvent,
	AbortOptions,
	AfterResponseHook,
	BeforeErrorHook,
	BeforeRequestHook,
	TransferStatus,
	ProgressEventHandler,
	EventRegistration,
	HookOptions,
	HttpErrorOptions,
	RequestBody,
	BufferableRequestBody,
	RequestBodyMethod,
	RequestEventHandler,
	RequestEventDataMap,
	RetryInfo,
	Entries,
	ReadOnlyEntries,
	RequestHeaders,
	RequestLifecycleEvent,
	RequestMethod,
	RequestOptions,
	RequestConfiguration,
	RequestTiming,
	RetryConfiguration,
	PublishOptions,
	RetryOptions,
	Result,
	ServerSentEvent,
	TypedRequestEventHandler,
	TypedResponse,
	DisposableResponse,
	DisposableAsyncIterable,
	DisposableStylesheet,
	ElementAttributes,
	ResponseBody,
	ResponseHandler,
	ResourceLoaderOptions,
	ResponseStatus,
	ContentType,
	SearchParameters,
	SanitizationPreset,
	SanitizationOptions,
	SanitizationConfiguration,
	TypedArray,
	XsrfOptions
};
