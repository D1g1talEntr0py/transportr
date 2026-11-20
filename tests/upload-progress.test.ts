import { describe, it, expect, vi, beforeEach, afterEach, expectTypeOf } from 'vitest';
import { Transportr } from '../src/transportr.js';
import type { TransferStatus, RequestBody } from '../src/@types/index.js';

function acceptsStreamBody<T>(body: RequestBody<T>): ReadableStream<T> {
	return body as ReadableStream<T>;
}

describe('Upload Progress', () => {
	const mockFetch = vi.fn();

	beforeEach(() => {
		global.fetch = mockFetch;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		Transportr.unregisterAll();
	});

	/**
	 * Mock fetch that consumes the request body stream to trigger upload progress callbacks.
	 * @param responseBody The JSON response to return.
	 * @returns A mock fetch implementation.
	 */
	const createStreamConsumingFetch = (responseBody: unknown) =>
		async (_url: string | URL, init?: RequestInit) => {
			const body = init?.body;
			if (body && typeof (body as ReadableStream).getReader === 'function') {
				const reader = (body as ReadableStream<Uint8Array>).getReader();
				while (!(await reader.read()).done) { /* consume stream */ }
			}
			return new Response(JSON.stringify(responseBody), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		};

	it('should invoke onUploadProgress callback for string/JSON body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const body = { name: 'Alice', data: 'x'.repeat(100) };
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));

		const progressUpdates: TransferStatus[] = [];
		await transportr.post('/users', body, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		const last = progressUpdates[progressUpdates.length - 1]!;
		const expectedSize = new TextEncoder().encode(JSON.stringify(body)).length;
		expect(last.loaded).toBe(expectedSize);
		expect(last.total).toBe(expectedSize);
		expect(last.percentage).toBe(100);
	});

	it('should invoke onUploadProgress callback for Blob body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const content = 'Hello World Binary Content';
		const blob = new Blob([content], { type: 'application/octet-stream' });
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));

		const progressUpdates: TransferStatus[] = [];
		await transportr.post('/upload', blob, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		const last = progressUpdates[progressUpdates.length - 1]!;
		expect(last.loaded).toBe(blob.size);
		expect(last.total).toBe(blob.size);
		expect(last.percentage).toBe(100);
	});

	it('should invoke onUploadProgress callback for ArrayBuffer body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const buffer = new TextEncoder().encode('binary data payload').buffer;
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));

		const progressUpdates: TransferStatus[] = [];
		await transportr.put('/upload', buffer, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		const last = progressUpdates[progressUpdates.length - 1]!;
		expect(last.loaded).toBe(buffer.byteLength);
		expect(last.total).toBe(buffer.byteLength);
		expect(last.percentage).toBe(100);
	});

	it('should report unknown total and null percentage for ReadableStream body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const data = new TextEncoder().encode('streamed data');
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(data);
				controller.close();
			}
		});
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));
		const typedStream = acceptsStreamBody(stream);
		expectTypeOf(typedStream).toEqualTypeOf<ReadableStream<Uint8Array>>();

		const progressUpdates: TransferStatus[] = [];
		await transportr.post('/stream', stream, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		const last = progressUpdates[progressUpdates.length - 1]!;
		expect(last.loaded).toBe(data.byteLength);
		expect(last.total).toBe(0);
		expect(last.percentage).toBeNull();
	});

	it('should not interfere when onUploadProgress is not set', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		}));

		const result = await transportr.post('/users', { name: 'Bob' });
		expect(result).toEqual({ ok: true });
	});

	it('should set duplex for a stream body even without upload progress', async () => {
		const transportr = new Transportr('https://api.example.com');
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([ 1, 2, 3 ]));
				controller.close();
			}
		});
		let capturedInit: RequestInit | undefined;
		mockFetch.mockImplementationOnce(async (_url, init) => {
			capturedInit = init;
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		});

		await transportr.post('/stream', stream);

		expect(capturedInit).toMatchObject({ duplex: 'half' });
	});

	it('should work with PUT method', async () => {
		const transportr = new Transportr('https://api.example.com');
		const body = { updated: true };
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));

		const progressUpdates: TransferStatus[] = [];
		await transportr.put('/resource/1', body, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		expect(progressUpdates[progressUpdates.length - 1]!.percentage).toBe(100);
	});

	it('should work with PATCH method', async () => {
		const transportr = new Transportr('https://api.example.com');
		const body = { field: 'value' };
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));

		const progressUpdates: TransferStatus[] = [];
		await transportr.patch('/resource/1', body, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		expect(progressUpdates[progressUpdates.length - 1]!.percentage).toBe(100);
	});

	it('should invoke onUploadProgress callback for TypedArray body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
		mockFetch.mockImplementation(createStreamConsumingFetch({ ok: true }));

		const progressUpdates: TransferStatus[] = [];
		await transportr.post('/upload', bytes, {
			onUploadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		const last = progressUpdates[progressUpdates.length - 1]!;
		expect(last.loaded).toBe(bytes.byteLength);
		expect(last.total).toBe(bytes.byteLength);
		expect(last.percentage).toBe(100);
	});

	it('should preserve raw binary bytes through the progress wrapper', async () => {
		const transportr = new Transportr('https://api.example.com');
		const bytes = new Uint8Array([ 0, 255, 1, 128, 2 ]);
		const received: number[] = [];
		mockFetch.mockImplementationOnce(async (_url, init) => {
			const reader = (init?.body as ReadableStream<Uint8Array>).getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) { break }
				received.push(...value);
			}
			return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
		});

		await transportr.post('/binary', bytes, { onUploadProgress: () => undefined });

		expect(received).toEqual([ ...bytes ]);
	});

	it('should cancel an upstream stream when the transport cancels its wrapped body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const upstreamCancel = vi.fn();
		const source = new ReadableStream<Uint8Array>({
			start(controller) { controller.enqueue(new Uint8Array([ 1, 2, 3 ])) },
			cancel: upstreamCancel
		});
		mockFetch.mockImplementationOnce(async (_url, init) => {
			const reader = (init?.body as ReadableStream<Uint8Array>).getReader();
			await reader.read();
			await reader.cancel();
			return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
		});

		await transportr.post('/cancel', source, { onUploadProgress: () => undefined });

		await vi.waitFor(() => expect(upstreamCancel).toHaveBeenCalledOnce());
	});

	it('should skip wrapping for unsupported body types like FormData', async () => {
		const transportr = new Transportr('https://api.example.com');
		const formData = new FormData();
		formData.append('field', 'value');
		const onUploadProgress = vi.fn();
		let capturedBody: BodyInit | null | undefined;

		mockFetch.mockImplementationOnce(async (_url, init) => {
			capturedBody = init?.body;
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		});

		await transportr.post('/upload', formData, { onUploadProgress });

		expect(capturedBody).toBe(formData);
		expect(onUploadProgress).not.toHaveBeenCalled();
	});

	it('should preserve URLSearchParams for native serialization', async () => {
		const transportr = new Transportr('https://api.example.com');
		const searchParams = new URLSearchParams({ field: 'value with spaces' });
		const onUploadProgress = vi.fn();
		let capturedBody: BodyInit | null | undefined;

		mockFetch.mockImplementationOnce(async (_url, init) => {
			capturedBody = init?.body;
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		});

		await transportr.post('/upload', searchParams, { onUploadProgress });

		expect(capturedBody).toBe(searchParams);
		expect(onUploadProgress).not.toHaveBeenCalled();
	});

	it('should not report progress when the request has no body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const onUploadProgress = vi.fn();

		mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		}));

		await expect(transportr.post('/ping', undefined, { onUploadProgress })).resolves.toEqual({ ok: true });

		expect(onUploadProgress).not.toHaveBeenCalled();
	});
});
