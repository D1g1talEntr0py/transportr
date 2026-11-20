import { describe, expect, it, vi } from 'vitest';
import { HttpError } from '../src/http-error.js';
import { ResponseStatus } from '../src/response-status.js';
import { Transportr } from '../src/transportr.js';

describe('HttpError', () => {
	it('should create an HttpError instance with correct properties', () => {
		const error = new HttpError(new ResponseStatus(404, 'Not Found'), { message: 'The resource requested was not found' });

		expect(error).toBeInstanceOf(Error);
		expect(error).toBeInstanceOf(HttpError);
		expect(error.message).toBe('The resource requested was not found');
		expect(error.statusCode).toBe(404);
		expect(error.statusText).toBe('Not Found');
		expect(error.entity).toBeUndefined();
		expect(error.toString()).toBe('HttpError: The resource requested was not found');
		expect(Object.prototype.toString.call(error)).toBe('[object HttpError]');
	});

	it('should bound an oversized first error chunk before decoding or accumulating it', async () => {
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.enqueue(new TextEncoder().encode('x'.repeat(2 * 1024 * 1024)));
			}
		});
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 500 }));

		const error = await new Transportr('http://example.com').get('/error').catch((cause: unknown) => cause as HttpError);
		if (!(error instanceof HttpError)) { throw error }

		expect(error.entity).toBe('x'.repeat(64 * 1024));
	});

	it('should preserve complete UTF-8 characters at the capture boundary', async () => {
		const body = new TextEncoder().encode('a'.repeat(65535) + '💩tail');
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ReadableStream({
			start(controller) {
				controller.enqueue(body);
				controller.close();
			}
		}), { status: 500 }));

		const error = await new Transportr('http://example.com').get('/error').catch((cause: unknown) => cause as HttpError);
		if (!(error instanceof HttpError)) { throw error }

		expect(error.entity).toBe('a'.repeat(65535));
		expect(error.entity).not.toContain('\ufffd');
	});

	it.each([
		[ 'two-byte', 'é', 65535 ],
		[ 'three-byte', '€', 65534 ],
		[ 'four-byte', '💩', 65533 ]
	])('should drop a split incomplete %s UTF-8 sequence at the capture boundary', async (_name, character, asciiLength) => {
		const encoder = new TextEncoder();
		const encoded = encoder.encode(character);
		const prefix = encoder.encode('a'.repeat(asciiLength));
		const firstChunk = new Uint8Array(65536);
		firstChunk.set(prefix);
		firstChunk.set(encoded.subarray(0, encoded.length - 1), prefix.length);
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(firstChunk);
				controller.enqueue(encoded.subarray(encoded.length - 1));
				controller.close();
			}
		});
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 500 }));

		const error = await new Transportr('http://example.com').get('/error').catch((cause: unknown) => cause as HttpError);
		if (!(error instanceof HttpError)) { throw error }

		expect(error.entity).toBe('a'.repeat(asciiLength));
		expect(error.entity).not.toContain('\ufffd');
	});

	it('should retain an error body that ends exactly at the capture limit', async () => {
		const expected = 'x'.repeat(64 * 1024);
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(expected, { status: 500 }));

		const error = await new Transportr('http://example.com').get('/error').catch((cause: unknown) => cause as HttpError);
		if (!(error instanceof HttpError)) { throw error }

		expect(error.entity).toBe(expected);
	});

	it('should use a custom error capture byte limit and capture no bytes at zero', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('abcdefgh', { status: 500 }));
		const limited = await new Transportr('http://example.com').get('/error', { maxErrorBodyBytes: 3 }).catch((cause: unknown) => cause as HttpError);
		if (!(limited instanceof HttpError)) { throw limited }
		expect(limited.entity).toBe('abc');

		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('abcdefgh', { status: 500 }));
		const disabled = await new Transportr('http://example.com').get('/error', { maxErrorBodyBytes: 0 }).catch((cause: unknown) => cause as HttpError);
		if (!(disabled instanceof HttpError)) { throw disabled }
		expect(disabled.entity).toBe('');
	});

	it('should apply the default error capture limit when the option is explicitly undefined', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('abcdefgh', { status: 500 }));
		const error = await new Transportr('http://example.com', { maxErrorBodyBytes: undefined }).get('/error', { maxErrorBodyBytes: undefined }).catch((cause: unknown) => cause as HttpError);
		if (!(error instanceof HttpError)) { throw error }

		expect(error.entity).toBe('abcdefgh');
	});

	it('should reject invalid error capture limits', async () => {
		for (const value of [ -1, 1.5, Number.POSITIVE_INFINITY, Number.NaN, Number.MAX_SAFE_INTEGER + 1 ]) {
			await expect(new Transportr('http://example.com').get('/error', { maxErrorBodyBytes: value })).rejects.toThrow(/maxErrorBodyBytes must be a finite non-negative safe integer/);
		}
	});

	it('should cancel and unlock an error body when capture is disabled or reading fails', async () => {
		let cancelled = false;
		const body = new ReadableStream<Uint8Array>({
			start(controller) { controller.enqueue(new TextEncoder().encode('discarded')) },
			cancel() { cancelled = true }
		});
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 500 }));

		await new Transportr('http://example.com').get('/error', { captureErrorBody: false }).catch(() => undefined);

		expect(cancelled).toBe(true);
		expect(body.locked).toBe(false);

		let failedBody: ReadableStream<Uint8Array>;
		fetchSpy.mockResolvedValue(new Response(failedBody = new ReadableStream({
			pull(controller) {
				controller.error(new Error('body failed'));
			}
		}), { status: 500 }));

		await new Transportr('http://example.com').get('/error').catch(() => undefined);

		expect(failedBody.locked).toBe(false);
	});

	it('should cancel the reader after bounded capture reaches its limit', async () => {
		const cancel = vi.fn();
		const body = new ReadableStream<Uint8Array>({
			pull(controller) { controller.enqueue(new TextEncoder().encode('abcdef')) },
			cancel
		});
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 500 }));

		await new Transportr('http://example.com').get('/error', { maxErrorBodyBytes: 3 }).catch(() => undefined);

		expect(cancel).toHaveBeenCalledOnce();
		expect(body.locked).toBe(false);
	});
});
