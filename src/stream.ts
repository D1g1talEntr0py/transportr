import { accepting } from './utils.js';
import { DefaultContentType } from './internal-constants.js';
import type { Json, ResponseHandler, ServerSentEvent } from './index.js';

/** Options for the streaming response parsers. */
type StreamParserOptions = {
	/** Maximum UTF-8 byte length of one SSE event or NDJSON record. Defaults to 1048576; zero rejects any non-empty record. */
	maxRecordBytes?: number
};

type ByteAccumulator = {
	chunks: Uint8Array<ArrayBufferLike>[];
	byteLength: number;
};

/** The default per-record byte bound, matching the `maxStreamRecordBytes` request default. */
const defaultMaxRecordBytes = 1024 * 1024;

const streamRecordLimitError = (maxRecordSize: number): Error => new Error(`Stream record size exceeds maximum limit of ${maxRecordSize} bytes`);

const appendBytes = (buffer: ByteAccumulator, value: Uint8Array<ArrayBufferLike>, maxRecordSize: number): void => {
	if (buffer.byteLength + value.byteLength > maxRecordSize) { throw streamRecordLimitError(maxRecordSize) }

	if (value.byteLength === 0) { return }

	buffer.chunks.push(value);
	buffer.byteLength += value.byteLength;
};

const takeBytes = (buffer: ByteAccumulator): Uint8Array<ArrayBufferLike> => {
	if (buffer.chunks.length === 0) { return new Uint8Array(0) }

	if (buffer.chunks.length === 1) {
		const [chunk] = buffer.chunks;
		buffer.chunks = [];
		buffer.byteLength = 0;

		return chunk;
	}

	const result = new Uint8Array(buffer.byteLength);
	let offset = 0;

	for (const chunk of buffer.chunks) {
		result.set(chunk, offset);
		offset += chunk.byteLength;
	}

	buffer.chunks = [];
	buffer.byteLength = 0;

	return result;
};

const findBytes = (value: Uint8Array, needle: Uint8Array, start: number): number => {
	outer: for (let index = start; index <= value.length - needle.length; index++) {
		for (let offset = 0; offset < needle.length; offset++) {
			if (value[index + offset] !== needle[offset]) { continue outer }
		}

		return index;
	}

	return -1;
};

/**
 * Reads newline, CR, and CRLF terminated lines without decoding incomplete UTF-8 input.
 * @param body The stream to read.
 * @param maxLineSize Maximum allowed byte length for an incomplete line.
 * @yields {{ line: string; byteLength: number }} Lines and their encoded byte lengths, including terminators.
 */
async function* readLines(body: ReadableStream<Uint8Array>, maxLineSize: number): AsyncGenerator<{ line: string; byteLength: number }> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	const buffer: ByteAccumulator = { chunks: [], byteLength: 0 };
	let pendingCR = false;

	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				if (pendingCR) {
					const line = takeBytes(buffer);
					yield { line: decoder.decode(line), byteLength: line.byteLength + 1 };
					pendingCR = false;
				}
				if (buffer.byteLength > 0) {
					const line = takeBytes(buffer);
					yield { line: decoder.decode(line), byteLength: line.byteLength };
				}
				break;
			}

			let offset = 0;
			if (pendingCR) {
				pendingCR = false;
				if (value[0] === 10) {
					const line = takeBytes(buffer);
					yield { line: decoder.decode(line), byteLength: line.byteLength + 2 };
					offset = 1;
				} else {
					const line = takeBytes(buffer);
					yield { line: decoder.decode(line), byteLength: line.byteLength + 1 };
				}
			}

			while (offset < value.length) {
				let terminator = -1;
				for (let index = offset; index < value.length; index++) {
					if (value[index] === 10 || value[index] === 13) { terminator = index; break }
				}

				if (terminator === -1) {
					appendBytes(buffer, value.subarray(offset), maxLineSize);
					break;
				}

				appendBytes(buffer, value.subarray(offset, terminator), maxLineSize);
				const isCR = value[terminator] === 13;

				if (isCR && terminator + 1 === value.length) {
					pendingCR = true;
					offset = value.length;
					continue;
				}

				const isCRLF = isCR && value[terminator + 1] === 10;
				const line = takeBytes(buffer);
				yield { line: decoder.decode(line), byteLength: line.byteLength + (isCRLF ? 2 : 1) };
				offset = terminator + (isCRLF ? 2 : 1);
			}
		}
	} finally {
		try { await reader.cancel() } catch { /* ignore */ } finally { reader.releaseLock() }
	}
}

/**
 * Reads delimited segments from a ReadableStream, yielding each segment as a string.
 * Handles buffering, UTF-8 decoding, byte-based record bounds, and reader cancellation.
 * @param body The ReadableStream to read from.
 * @param delimiter The delimiter string that separates segments.
 * @param flushRemaining Whether to yield remaining buffered content when the stream ends.
 * @param maxRecordSize Maximum allowed byte length for a single delimited record. Defaults to 1 MB.
 * @yields {string} Each delimited segment as a raw string.
 */
async function* readDelimited(body: ReadableStream<Uint8Array>, delimiter: string, flushRemaining: boolean, maxRecordSize = defaultMaxRecordBytes): AsyncGenerator<string> {
	if (delimiter.length === 0) { throw new Error('Delimiter must not be empty') }

	const reader = body.getReader();
	const decoder = new TextDecoder();
	const delimiterBytes = new TextEncoder().encode(delimiter);
	let pending: Uint8Array<ArrayBufferLike> = new Uint8Array(0);

	try {
		for (;;) {
			const { done, value } = await reader.read();

			if (done) { break }

			const combined: Uint8Array<ArrayBufferLike> = pending.length === 0 ? value : new Uint8Array(pending.length + value.length);

			if (combined !== value) {
				combined.set(pending, 0);
				combined.set(value, pending.length);
			}

			let cursor = 0;
			while (cursor <= combined.length - delimiterBytes.length) {
				const index = findBytes(combined, delimiterBytes, cursor);
				if (index === -1) {
					if (combined.length - cursor > maxRecordSize) { throw streamRecordLimitError(maxRecordSize) }

					break;
				}

				const record = combined.subarray(cursor, index);

				if (record.byteLength > maxRecordSize) { throw streamRecordLimitError(maxRecordSize) }

				yield decoder.decode(record);
				cursor = index + delimiterBytes.length;
			}

			pending = combined.subarray(cursor);
			if (pending.length > maxRecordSize) { throw streamRecordLimitError(maxRecordSize) }
		}

		if (flushRemaining && pending.length > 0) {
			const remaining = decoder.decode(pending).trim();
			if (remaining) { yield remaining }
		}
	} finally {
		try { await reader.cancel() } catch { /* ignore */ } finally { reader.releaseLock() }
	}
}

/**
 * Parses a text/event-stream response into an AsyncIterable of ServerSentEvent objects.
 * Follows the WHATWG EventSource / Server-Sent Events specification:
 * - Supports CRLF (\r\n), LF (\n), and CR (\r) line terminators.
 * - Parses event, data, id, and retry fields.
 * - Strips single leading space after colon separator.
 * - Handles multi-line data fields joined with \n.
 * - Ignores id fields containing U+0000 (NUL); empty id resets lastEventId to ''.
 * - Validates retry field to strictly decimal ASCII digits.
 * - Discards an incomplete event (no terminating blank line) at end of stream.
 * - Enforces the configured byte bound per event to prevent memory denial-of-service.
 * - The returned iterable respects abort signals — iteration ends when the stream closes or is aborted.
 * @param response The response object from the fetch request.
 * @param options Optional stream limits.
 * @returns An AsyncIterable of parsed ServerSentEvent objects.
 */
const handleEventStream = (response: Response, options: { maxRecordBytes?: number } = {}): AsyncIterable<ServerSentEvent> => ({
	/** @yields {ServerSentEvent} Parsed ServerSentEvent objects from the stream. */
	async *[Symbol.asyncIterator]() {
		const body = response.body;

		if (!body) { return }

		const maxRecordSize = options.maxRecordBytes ?? defaultMaxRecordBytes;
		let eventType = 'message';
		let dataBuffer = '';
		let hasData = false;
		let lastEventId = '';
		let retry: number | undefined;
		let eventByteLength = 0;
		const dispatchEvent = (): ServerSentEvent | undefined => {
			const event = hasData ? { event: eventType, data: dataBuffer, id: lastEventId, retry } : undefined;
			dataBuffer = '';
			hasData = false;
			eventType = 'message';
			retry = undefined;
			eventByteLength = 0;

			return event;
		};
		const processLine = (line: string): ServerSentEvent | undefined => {
			if (line.length === 0) { return dispatchEvent() }

			if (line.charCodeAt(0) === 58) { return undefined }

			const colonIndex = line.indexOf(':');
			const field = colonIndex === -1 ? line : line.slice(0, colonIndex);
			const value = colonIndex === -1 ? '' : line.charCodeAt(colonIndex + 1) === 32 ? line.slice(colonIndex + 2) : line.slice(colonIndex + 1);

			switch (field) {
				case 'event': {
					eventType = value;
					break;
				}
				case 'data': {
					dataBuffer += hasData ? `\n${value}` : value;
					hasData = true;
					break;
				}
				case 'id': {
					if (!value.includes('\0')) { lastEventId = value }
					break;
				}
				case 'retry': {
					if (/^[0-9]+$/.test(value)) { retry = Number(value) }
					break;
				}
			}

			return undefined;
		};

		for await (const { line, byteLength } of readLines(body, maxRecordSize)) {
			eventByteLength += byteLength;

			if (eventByteLength > maxRecordSize) { throw streamRecordLimitError(maxRecordSize) }

			const event = processLine(line);

			if (event) { yield event }
		}
		// Per WHATWG, an event not terminated by a blank line before EOF is discarded.
	}
});

/**
 * Parses an NDJSON (Newline Delimited JSON) response into an AsyncIterable of typed JSON values.
 * Each line of the response is parsed as an independent JSON object.
 * The returned iterable respects abort signals — iteration ends when the stream closes or is aborted.
 * @param response The response object from the fetch request.
 * @param options Optional stream limits.
 * @returns An AsyncIterable of parsed JSON values.
 */
const handleNdjsonStream = <T = Json>(response: Response, options: { maxRecordBytes?: number } = {}): AsyncIterable<T> => ({
	/** @yields {T} Parsed JSON values from the NDJSON stream. */
	async *[Symbol.asyncIterator]() {
		for await (const line of readDelimited(response.body!, '\n', true, options.maxRecordBytes ?? defaultMaxRecordBytes)) {
			const trimmed = line.trim();
			if (trimmed) { yield JSON.parse(trimmed) as T }
		}
	}
});

/**
 * Validates a record byte bound before it can control stream buffering.
 * @param maxRecordBytes The byte bound to validate.
 * @returns The validated byte bound.
 */
const validateMaxRecordBytes = (maxRecordBytes: number): number => {
	if (Number.isSafeInteger(maxRecordBytes) && maxRecordBytes >= 0) { return maxRecordBytes }

	throw new RangeError('maxRecordBytes must be a finite non-negative safe integer');
};

/**
 * Creates a response handler that parses a `text/event-stream` body into Server-Sent Events. Use it with
 * `ResponsePromise.as()` on any request; it sends `Accept: text/event-stream`.
 *
 * The request completes once the handler returns the iterable, so the caller owns the body from then on, as with
 * `stream()`: iterate it to the end or stop early to release it. For a request that stays owned (and abortable)
 * until iteration ends, use `Transportr#getEventStream()`.
 * @param options Optional stream limits.
 * @returns A response handler resolving to an AsyncIterable of parsed events.
 * @throws {RangeError} If `maxRecordBytes` is not a finite non-negative safe integer.
 * @example
 * ```typescript
 * for await (const event of await api.post('/chat', { prompt }).as(sse())) { console.log(event.data) }
 * ```
 */
const sse = ({ maxRecordBytes = defaultMaxRecordBytes }: StreamParserOptions = {}): ResponseHandler<AsyncIterable<ServerSentEvent>> => {
	const options = { maxRecordBytes: validateMaxRecordBytes(maxRecordBytes) };

	return accepting(DefaultContentType.EVENT_STREAM, (response) => Promise.resolve(handleEventStream(response, options)));
};

/**
 * Creates a response handler that parses an NDJSON (Newline Delimited JSON) body into JSON values. Use it with
 * `ResponsePromise.as()` on any request; it sends `Accept: application/x-ndjson`.
 *
 * The request completes once the handler returns the iterable, so the caller owns the body from then on, as with
 * `stream()`. For a request that stays owned (and abortable) until iteration ends, use `Transportr#getJsonStream()`.
 * @template T The caller-asserted type of each record (defaults to Json); it is not validated at runtime.
 * @param options Optional stream limits.
 * @returns A response handler resolving to an AsyncIterable of parsed records.
 * @throws {RangeError} If `maxRecordBytes` is not a finite non-negative safe integer.
 */
const ndjson = <T = Json>({ maxRecordBytes = defaultMaxRecordBytes }: StreamParserOptions = {}): ResponseHandler<AsyncIterable<T>> => {
	const options = { maxRecordBytes: validateMaxRecordBytes(maxRecordBytes) };

	return accepting(DefaultContentType.NDJSON, (response) => Promise.resolve(handleNdjsonStream<T>(response, options)));
};

export { sse, ndjson };
export type { StreamParserOptions };
