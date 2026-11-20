import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Transportr } from '../src/transportr.js';
import type { TransferStatus } from '../src/@types/index.js';

describe('Download Progress', () => {
	const mockFetch = vi.fn();

	beforeEach(() => {
		global.fetch = mockFetch;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		Transportr.unregisterAll();
	});

	/**
	 * Creates a ReadableStream from a string, split into chunks.
	 * @param data The full data string.
	 * @param chunkSize The size of each chunk in bytes.
	 * @returns A ReadableStream.
	 */
	const createChunkedStream = (data: string, chunkSize: number): ReadableStream<Uint8Array> => {
		const encoder = new TextEncoder();
		const bytes = encoder.encode(data);
		let offset = 0;
		return new ReadableStream({
			pull(controller) {
				if (offset < bytes.length) {
					const end = Math.min(offset + chunkSize, bytes.length);
					controller.enqueue(bytes.slice(offset, end));
					offset = end;
				} else {
					controller.close();
				}
			}
		});
	};

	it('should invoke onDownloadProgress callback with loaded bytes', async () => {
		const transportr = new Transportr('https://api.example.com');
		const body = '{"data":"hello world, this is a test payload"}';
		const stream = createChunkedStream(body, 10);

		mockFetch.mockResolvedValueOnce(new Response(stream, {
			status: 200,
			headers: {
				'content-type': 'application/json',
				'content-length': String(new TextEncoder().encode(body).length)
			}
		}));

		const progressUpdates: TransferStatus[] = [];
		await transportr.getJson('/data', {
			onDownloadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		// Last update should have loaded equal to total
		const last = progressUpdates[progressUpdates.length - 1]!;
		expect(last.loaded).toBe(new TextEncoder().encode(body).length);
		expect(last.total).toBe(new TextEncoder().encode(body).length);
		expect(last.percentage).toBe(100);
	});

	it('should report an unknown total when content-length is missing', async () => {
		const transportr = new Transportr('https://api.example.com');
		const body = '{"data":"test"}';
		const stream = createChunkedStream(body, 5);

		mockFetch.mockResolvedValueOnce(new Response(stream, {
			status: 200,
			headers: { 'content-type': 'application/json' }
			// No content-length
		}));

		const progressUpdates: TransferStatus[] = [];
		await transportr.getJson('/data', {
			onDownloadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		expect(progressUpdates.length).toBeGreaterThan(0);
		for (const update of progressUpdates) {
			expect(update.total).toBeNull();
			expect(update.percentage).toBeNull();
		}
		const last = progressUpdates[progressUpdates.length - 1]!;
		expect(last.loaded).toBe(new TextEncoder().encode(body).length);
	});

	it.each([ 'invalid', '-1', '1.5', '1e2' ])('should report an unknown total for invalid content-length %s', async (contentLength) => {
		const transportr = new Transportr('https://api.example.com');
		const progressUpdates: TransferStatus[] = [];
		mockFetch.mockResolvedValueOnce(new Response('payload', {
			status: 200,
			headers: { 'content-type': 'text/plain', 'content-length': contentLength }
		}));

		const response = await transportr.request('/data', { onDownloadProgress: progress => progressUpdates.push({ ...progress }) });
		await response.text();

		expect(progressUpdates.at(-1)).toMatchObject({ total: null, percentage: null });
	});

	it.each([ 'gzip', 'br' ])('should report an unknown total for decoded %s bodies', async (encoding) => {
		const transportr = new Transportr('https://api.example.com');
		const progressUpdates: TransferStatus[] = [];
		mockFetch.mockResolvedValueOnce(new Response('decoded payload', {
			status: 200,
			headers: { 'content-type': 'text/plain', 'content-encoding': encoding, 'content-length': '4' }
		}));

		const response = await transportr.request('/data', { onDownloadProgress: progress => progressUpdates.push({ ...progress }) });
		await response.text();

		expect(progressUpdates.at(-1)).toMatchObject({ loaded: 15, total: null, percentage: null });
	});

	it('should preserve response metadata and clone body semantics', async () => {
		const transportr = new Transportr('https://api.example.com');
		const source = new Response('response body', { status: 201, statusText: 'Created', headers: { 'content-length': '13' } });
		Object.defineProperties(source, {
			url: { value: 'https://cdn.example.com/resource' },
			redirected: { value: true },
			type: { value: 'cors' }
		});
		mockFetch.mockResolvedValueOnce(source);

		const response = await transportr.request('/data', { onDownloadProgress: () => undefined });
		const clone = response.clone();

		expect(response.url).toBe(source.url);
		expect(response.redirected).toBe(true);
		expect(response.type).toBe('cors');
		expect(response.status).toBe(201);
		expect(response.statusText).toBe('Created');
		expect(clone.url).toBe(source.url);
		expect(clone.redirected).toBe(true);
		expect(clone.type).toBe('cors');
		expect(await response.text()).toBe('response body');
		expect(await clone.text()).toBe('response body');
	});

	it('should not report a decoded total for redirected responses', async () => {
		const transportr = new Transportr('https://api.example.com');
		const progressUpdates: TransferStatus[] = [];
		const source = new Response('redirected body', {
			status: 200,
			headers: { 'content-type': 'text/plain', 'content-length': '14' }
		});
		Object.defineProperty(source, 'redirected', { value: true });
		mockFetch.mockResolvedValueOnce(source);

		const response = await transportr.request('/data', { onDownloadProgress: progress => progressUpdates.push({ ...progress }) });
		await response.text();

		expect(progressUpdates.at(-1)).toMatchObject({ total: null, percentage: null });
	});

	it('should leave empty bodies untouched and emit no progress event', async () => {
		const transportr = new Transportr('https://api.example.com');
		const onProgress = vi.fn();
		mockFetch.mockResolvedValueOnce(new Response(null, { status: 204, statusText: 'No Content' }));

		const response = await transportr.request('/data', { onDownloadProgress: onProgress });

		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(onProgress).not.toHaveBeenCalled();
	});

	it('should complete cleanly when the consumer cancels the wrapped body', async () => {
		const transportr = new Transportr('https://api.example.com');
		const upstreamCancel = vi.fn();
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) { controller.enqueue(new Uint8Array([ 1, 2, 3 ])) },
			cancel: upstreamCancel
		});
		mockFetch.mockResolvedValueOnce(new Response(stream, { status: 200 }));

		const response = await transportr.request('/data', { onDownloadProgress: () => undefined });
		const reader = response.body!.getReader();
		await reader.read();
		await reader.cancel();
		await vi.waitFor(() => expect(upstreamCancel).toHaveBeenCalledOnce());
	});

	it('should allow an afterResponse clone to be consumed independently', async () => {
		const transportr = new Transportr('https://api.example.com');
		let cloneText: Promise<string> | undefined;
		const progress: TransferStatus[] = [];
		mockFetch.mockResolvedValueOnce(new Response('cloned body', {
			status: 200,
			headers: { 'content-type': 'text/plain', 'content-length': '11' }
		}));

		const response = await transportr.request('/clone', {
			onDownloadProgress: update => progress.push({ ...update }),
			hooks: { afterResponse: [value => { cloneText = value.clone().text(); return value }] }
		});

		expect(await response.text()).toBe('cloned body');
		expect(await cloneText).toBe('cloned body');
		expect(progress.at(-1)).toMatchObject({ loaded: 11, total: 11, percentage: 100 });
	});

	it('should show increasing loaded values', async () => {
		const transportr = new Transportr('https://api.example.com');
		const body = 'A'.repeat(100);
		const stream = createChunkedStream(body, 20);

		mockFetch.mockResolvedValueOnce(new Response(stream, {
			status: 200,
			headers: {
				'content-type': 'text/plain',
				'content-length': '100'
			}
		}));

		const progressUpdates: TransferStatus[] = [];
		await transportr.get('/data', {
			onDownloadProgress: (progress: TransferStatus) => progressUpdates.push({ ...progress })
		});

		// Each update should have a greater loaded than the previous
		for (let i = 1; i < progressUpdates.length; i++) {
			expect(progressUpdates[i]!.loaded).toBeGreaterThan(progressUpdates[i - 1]!.loaded);
		}
	});

	it('should not interfere when onDownloadProgress is not set', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		}));

		const result = await transportr.getJson('/data');
		expect(result).toEqual({ ok: true });
	});
});
