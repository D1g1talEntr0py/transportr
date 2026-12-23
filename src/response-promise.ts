import { handleBlob, handleBuffer, handleJson, handleReadableStream, handleText } from './response-handlers';
import type { Json, ResponseHandler } from './index.js';

/** Runs the request once, decoding the response with the selected handler or automatic content-type dispatch. */
type ResponseExecutor = (handler: ResponseHandler | undefined) => Promise<unknown>;

/** Mirrors the `Promise`/`PromiseLike` rejection callback (`reason: any`) so typed handlers such as `(error: HttpError) => …` keep compiling. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RejectionHandler<T> = ((reason: any) => T | PromiseLike<T>) | null;

/**
 * The pending result of a request. Awaiting it directly resolves to the automatically decoded body (selected by the
 * response Content-Type), typed `unknown`. Selecting a decoder such as `json()`, `text()` or `as()` synchronously,
 * in the same tick as the request call, chooses how the single response body is read and sets the request `Accept`
 * header from the decoder before configuration, hooks and fetch run.
 *
 * The request is sent on the next microtask whether or not the result is ever observed. A decoder can be selected
 * once, and only before the request starts or the result is observed; later selections throw a `TypeError`.
 * Every observation shares one underlying result, so the request is never repeated and the body is never re-read.
 */
class ResponsePromise implements PromiseLike<unknown> {
	readonly #result: Promise<unknown>;
	#handler: ResponseHandler | undefined;
	#locked = false;

	/**
	 * Schedules the request on the next microtask.
	 * @param execute Runs the request with the selected decoder, or `undefined` for automatic decoding.
	 */
	constructor(execute: ResponseExecutor) {
		this.#result = Promise.resolve().then(() => {
			this.#locked = true;

			return execute(this.#handler);
		});
	}

	/**
	 * Attaches callbacks for the automatically decoded result (or the selected decoder's result).
	 * @param onfulfilled Called with the decoded response body.
	 * @param onrejected Called with the request or decoding error.
	 * @returns A promise for the callback result.
	 */
	then<TResult1 = unknown, TResult2 = never>(onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null, onrejected?: RejectionHandler<TResult2>): Promise<TResult1 | TResult2> {
		this.#locked = true;

		return this.#result.then(onfulfilled, onrejected);
	}

	/**
	 * Attaches a callback for the request or decoding error.
	 * @param onrejected Called with the request or decoding error.
	 * @returns A promise for the decoded body or the callback result.
	 */
	catch<TResult = never>(onrejected?: RejectionHandler<TResult>): Promise<unknown> {
		this.#locked = true;

		return this.#result.catch(onrejected);
	}

	/**
	 * Attaches a callback invoked when the request settles.
	 * @param onfinally Called once the request settles.
	 * @returns A promise settled like this result.
	 */
	finally(onfinally?: (() => void) | null): Promise<unknown> {
		this.#locked = true;

		return this.#result.finally(onfinally);
	}

	/**
	 * Parses the response body as JSON regardless of its Content-Type. Empty bodies and 204/205 responses resolve to `undefined`.
	 * @template T The caller-asserted JSON shape; it is not validated at runtime.
	 * @returns A promise for the parsed JSON value.
	 */
	json<T = Json>(): Promise<T | undefined> {
		return this.as(handleJson as ResponseHandler<T | undefined>);
	}

	/**
	 * Reads the response body as text.
	 * @returns A promise for the body text.
	 */
	text(): Promise<string> {
		return this.as(handleText);
	}

	/**
	 * Reads the response body as a Blob.
	 * @returns A promise for the body Blob.
	 */
	blob(): Promise<Blob> {
		return this.as(handleBlob);
	}

	/**
	 * Reads the response body as an ArrayBuffer.
	 * @returns A promise for the body bytes.
	 */
	arrayBuffer(): Promise<ArrayBuffer> {
		return this.as(handleBuffer);
	}

	/**
	 * Resolves to the unread response body stream.
	 * @returns A promise for the body stream, or `null` when the response has no body.
	 */
	stream(): Promise<ReadableStream<Uint8Array> | null> {
		return this.as(handleReadableStream);
	}

	/**
	 * Decodes the response with a custom handler. The handler's optional `accept` metadata is sent as the `Accept` header.
	 * @template T The handler result type.
	 * @param handler The response handler that reads the body.
	 * @returns A promise for the handler result.
	 * @throws {TypeError} If `handler` is not a function, a decoder was already selected, or the request already started or was observed.
	 */
	as<T>(handler: ResponseHandler<T>): Promise<T> {
		if (typeof handler !== 'function') { throw new TypeError('ResponsePromise.as() expects a response handler function') }
		if (this.#handler) { throw new TypeError('A response decoder has already been selected for this request') }
		if (this.#locked) { throw new TypeError('A response decoder must be selected synchronously, before the request starts or its result is observed') }

		this.#handler = handler;

		return this.#result as Promise<T>;
	}

	/**
	 * Identifies the object in `Object.prototype.toString` output.
	 * @returns The string tag.
	 */
	get [Symbol.toStringTag](): string {
		return 'ResponsePromise';
	}
}

export { ResponsePromise };
export type { ResponseExecutor };
