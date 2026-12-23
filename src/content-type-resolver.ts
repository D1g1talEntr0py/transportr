import { MediaType } from '@d1g1tal/media-type';
import { EvictingCache } from 'evicting-cache';
import { defaultMediaType } from './constants.js';
import { handleJson, handleText, lazyHandleXml } from './response-handlers.js';
import type { ContentType, Entries, ResponseHandler } from './index.js';

/** Cache for parsed MediaType instances to avoid re-parsing the same content-type strings */
const mediaTypeCache = new EvictingCache<string, MediaType>(100);
/** Cache mapping raw response Content-Type header strings to their resolved ResponseHandler (or null when no handler matches). */
const handlerResolutionCache = new EvictingCache<string, ResponseHandler | null>(100);

mediaTypeCache.put(defaultMediaType.toString(), defaultMediaType);

/**
 * Parses a content-type string into a MediaType instance with caching.
 * @param contentType The content-type string to parse.
 * @returns The parsed MediaType instance, or undefined if parsing fails.
 */
const getOrParseMediaType = (contentType: string): MediaType | undefined => {
	const cached = mediaTypeCache.get(contentType);

	if (cached !== null) { return cached }

	const mediaType = MediaType.parse(contentType) ?? undefined;

	if (mediaType !== undefined) {
		mediaTypeCache.put(contentType, mediaType);
	}

	return mediaType;
};

/**
 * Resolves a parsed media type against the ordered handler registry and fallbacks.
 * @param mediaType The parsed response media type.
 * @param handlers The ordered content-type handler registry.
 * @returns The matching response handler, if any.
 */
const matchResponseHandler = (mediaType: MediaType, handlers: Entries<ContentType, ResponseHandler>): ResponseHandler | undefined => {
	for (const [ contentTypeKey, responseHandler ] of handlers) {
		if (mediaType.matches(contentTypeKey)) { return responseHandler }
	}

	// Structured syntax suffix fallback for types like application/*+json and application/*+xml.
	const subtype = mediaType.subtype;

	switch (true) {
		case subtype.endsWith('+json'): { return handleJson }
		case subtype.endsWith('+xml'): { return lazyHandleXml }
		case mediaType.type === 'text': { return handleText }
		default: { return }
	}
};

/**
 * Returns the response handler for a response Content-Type, caching the result per exact header value.
 * @param contentType The response Content-Type header value.
 * @param handlers The ordered content-type handler registry.
 * @returns The matching response handler, or undefined when the type is malformed or unsupported.
 */
const resolveResponseHandler = (contentType: string, handlers: Entries<ContentType, ResponseHandler>): ResponseHandler | undefined => {
	if (handlerResolutionCache.has(contentType)) { return handlerResolutionCache.get(contentType) ?? undefined }

	const mediaType = getOrParseMediaType(contentType);
	const handler = mediaType ? matchResponseHandler(mediaType, handlers) ?? null : null;
	handlerResolutionCache.put(contentType, handler);

	return handler ?? undefined;
};

/** Clears cached handler resolutions after the handler registry changes. */
const clearResolvedHandlers = (): void => {
	handlerResolutionCache.clear();
};

export { resolveResponseHandler, clearResolvedHandlers };
