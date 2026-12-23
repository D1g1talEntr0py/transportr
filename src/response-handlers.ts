import { DefaultContentType } from './internal-constants.js';
import { accepting, unlessAborted } from './utils.js';
import type * as DomHandlers from './dom/handlers.js';
import type { Json, ResponseHandler } from './index.js';

/**
 * Handles a text response.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a string
 */
const handleText: ResponseHandler<string> = accepting(DefaultContentType.TEXT, (response) => response.text());

/**
 * Handles a JSON response.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a JsonObject or undefined for empty/no-content responses.
 */
const handleJson: ResponseHandler<Json | undefined> = accepting(DefaultContentType.JSON, async (response) => {
	if (response.status === 204 || response.status === 205) { return undefined }

	const text = await response.text();

	return !text || text.trim().length === 0 ? undefined : JSON.parse(text) as Json;
});

/**
 * Handles a Blob response.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a Blob
 */
const handleBlob: ResponseHandler<Blob> = accepting(DefaultContentType.BIN, (response) => response.blob());

/**
 * Handles a buffer response.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to an ArrayBuffer
 */
const handleBuffer: ResponseHandler<ArrayBuffer> = accepting(DefaultContentType.BIN, (response) => response.arrayBuffer());

/**
 * Handles a ReadableStream response.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a ReadableStream
 */
const handleReadableStream: ResponseHandler<ReadableStream<Uint8Array> | null> = accepting(DefaultContentType.BIN, (response) => Promise.resolve(response.body));

/** The DOM handler module, loaded on first use so DOM parsing and sanitization stay out of the initial module graph. */
let domHandlers: Promise<typeof DomHandlers> | undefined;

/**
 * Loads the DOM handler module once. A failed load is not cached, so a later response can retry it.
 * @returns A promise for the DOM handler module.
 */
const loadDomHandlers = (): Promise<typeof DomHandlers> => domHandlers ??= import('./dom/handlers.js').catch((cause: unknown) => {
	domHandlers = undefined;
	throw cause;
});

/**
 * Creates a built-in DOM handler that loads the DOM handler module only when such a response arrives. If loading fails
 * or the request aborts first, the body is cancelled and the handler rejects without parsing; it never falls back to
 * unsanitized markup.
 * @param accept The media range the handler requests.
 * @param select Picks the handler from the loaded module.
 * @returns The lazy response handler.
 */
const lazyDomHandler = <T>(accept: string, select: (handlers: typeof DomHandlers) => ResponseHandler<T>): ResponseHandler<T> => accepting(accept, async (response, options) => {
	let handlers: typeof DomHandlers;
	try {
		handlers = await unlessAborted(loadDomHandlers(), options?.signal);
		options?.signal?.throwIfAborted();
	} catch (cause) {
		try { await response.body?.cancel() } catch { /* already released */ }
		throw cause;
	}

	return select(handlers)(response, options);
});

/** Parses a sanitized HTML Document, loading the DOM handler module on first use. */
const lazyHandleHtml: ResponseHandler<Document> = lazyDomHandler(DefaultContentType.HTML, ({ handleHtml }) => handleHtml);

/** Parses a sanitized XML Document, loading the DOM handler module on first use. */
const lazyHandleXml: ResponseHandler<Document> = lazyDomHandler(DefaultContentType.XML, ({ handleXml }) => handleXml);

/** Loads an image element, loading the DOM handler module on first use. */
const lazyHandleImage: ResponseHandler<HTMLImageElement> = lazyDomHandler('image/*', ({ handleImage }) => handleImage);

export {
	handleText,
	handleJson,
	handleBlob,
	handleBuffer,
	handleReadableStream,
	lazyHandleHtml,
	lazyHandleXml,
	lazyHandleImage
};
