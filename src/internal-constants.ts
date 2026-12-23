import { ResponseStatus } from './response-status.js';
import type { AbortEvent, TimeoutEvent, RequestMethod } from './index.js';

const endsWithSlashRegEx: RegExp = /\/$/;
/** Default XSRF cookie name */
const XSRF_COOKIE_NAME = 'XSRF-TOKEN';
/** Default XSRF header name */
const XSRF_HEADER_NAME = 'X-XSRF-TOKEN';

/** Media types with built-in response handlers. Distinct from the full public `ContentType` map in content-type.ts. */
const DefaultContentType = {
	PNG: 'image/png',
	TEXT: 'text/plain',
	JSON: 'application/json',
	HTML: 'text/html',
	JAVA_SCRIPT: 'text/javascript',
	CSS: 'text/css',
	XML: 'application/xml',
	BIN: 'application/octet-stream',
	EVENT_STREAM: 'text/event-stream',
	NDJSON: 'application/x-ndjson'
} as const;

/** The serialized default media type (`defaultMediaType.toString()`), used for the default `Content-Type` and `Accept` headers. */
const defaultContentTypeHeader = 'application/json;charset=utf-8';
const defaultOrigin: string = globalThis.location?.origin ?? 'http://localhost';

/** Constant object for caching policies */
const RequestCachingPolicy = {
	DEFAULT: 'default',
	FORCE_CACHE: 'force-cache',
	NO_CACHE: 'no-cache',
	NO_STORE: 'no-store',
	ONLY_IF_CACHED: 'only-if-cached',
	RELOAD: 'reload'
} as const;

/** Constant object for request events */
const RequestEvent = {
	CONFIGURED: 'configured',
	SUCCESS: 'success',
	ERROR: 'error',
	ABORTED: 'aborted',
	TIMEOUT: 'timeout',
	RETRY: 'retry',
	COMPLETE: 'complete',
	ALL_COMPLETE: 'all-complete'
} as const;

/** Constant object for signal events */
const SignalEvents = {
	ABORT: 'abort',
	TIMEOUT: 'timeout'
} as const;

/** Constant object for signal errors */
const SignalErrors = {
	ABORT: 'AbortError',
	TIMEOUT: 'TimeoutError'
} as const;

/**
 * Creates a new custom abort event.
 * @returns A new AbortEvent instance.
 */
const abortEvent = (): AbortEvent => new CustomEvent(SignalEvents.ABORT, { detail: { cause: SignalErrors.ABORT } });

/**
 * Creates a new custom timeout event.
 * @returns A new TimeoutEvent instance.
 */
const timeoutEvent = (): TimeoutEvent => new CustomEvent(SignalEvents.TIMEOUT, { detail: { cause: SignalErrors.TIMEOUT } });

/** Array of request body methods */
const requestBodyMethods: ReadonlyArray<RequestMethod> = [ 'POST', 'PUT', 'PATCH', 'DELETE' ];

/** Response status for internal server error */
const internalServerError: ResponseStatus = new ResponseStatus(500, 'Internal Server Error');

/** Response status for aborted request */
const aborted: ResponseStatus = new ResponseStatus(499, 'Aborted');

/** Response status for timed out request */
const timedOut: ResponseStatus = new ResponseStatus(504, 'Request Timeout');

/** Default HTTP status codes that trigger a retry */
const retryStatusCodes: Array<number> = [ 408, 413, 429, 500, 502, 503, 504 ];

/** Default HTTP methods allowed to retry (idempotent methods only) */
const retryMethods: Array<RequestMethod> = [ 'GET', 'PUT', 'HEAD', 'DELETE', 'OPTIONS' ];

/** Default delay in ms before the first retry */
const retryDelay: number = 300;

/** Default backoff factor applied after each retry attempt */
const retryBackoffFactor: number = 2;

export {
	aborted,
	abortEvent,
	endsWithSlashRegEx,
	internalServerError,
	DefaultContentType,
	defaultContentTypeHeader,
	defaultOrigin,
	requestBodyMethods,
	RequestCachingPolicy,
	retryBackoffFactor,
	retryDelay,
	retryMethods,
	retryStatusCodes,
	RequestEvent,
	SignalErrors,
	SignalEvents,
	timedOut,
	timeoutEvent,
	XSRF_COOKIE_NAME,
	XSRF_HEADER_NAME
};
export type DefaultContentType = (typeof DefaultContentType)[keyof typeof DefaultContentType];
export type RequestEvent = (typeof RequestEvent)[keyof typeof RequestEvent];
