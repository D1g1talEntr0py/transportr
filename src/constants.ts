import { MediaType } from '@d1g1tal/media-type';
import { DefaultContentType } from './internal-constants.js';

const defaultCharset = { charset: 'utf-8' } as const;
const defaultMediaType: MediaType = new MediaType(DefaultContentType.JSON, defaultCharset);

export {
	aborted,
	abortEvent,
	endsWithSlashRegEx,
	internalServerError,
	DefaultContentType,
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
} from './internal-constants.js';
export { defaultMediaType };
