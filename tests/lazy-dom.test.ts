import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { lazyHandleHtml } from '../src/response-handlers.js';
import { startTestServer, type TestServer } from './scripts/server.js';

// The root entry decodes HTML/XML through lazy built-ins; this file never imports the /dom entry.
type DomHandlersModule = typeof import('../src/dom/handlers.js');

const unsafeHtml = '<p onclick="steal()">Hi</p><script>alert(1)</script><img src="x" onerror="alert(1)">';
const unsafeXml = '<root><script>alert(1)</script><item onload="steal()">value</item></root>';

/**
 * Imports a fresh copy of the core so module mocks apply to its lazy DOM import.
 * @returns The freshly imported Transportr class.
 */
const importFreshTransportr = async (): Promise<typeof Transportr> => (await import('../src/transportr.js')).Transportr;

describe('root lazy DOM decoding', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });

	afterEach(() => {
		server.reset();
		vi.doUnmock('../src/dom/handlers.js');
		vi.restoreAllMocks();
	});

	it('decodes HTML into a sanitized Document', async () => {
		const document_ = await new Transportr(server.url).get('/typed', { searchParams: { type: 'text/html', body: unsafeHtml } }) as Document;

		expect(document_.nodeType).toBe(9);
		expect(document_.querySelector('p')?.textContent).toBe('Hi');
		expect(document_.querySelector('p')?.hasAttribute('onclick')).toBe(false);
		expect(document_.querySelector('script')).toBeNull();
		expect(document_.querySelector('img')?.hasAttribute('onerror')).toBe(false);
	});

	it('decodes XML into a sanitized Document', async () => {
		const document_ = await new Transportr(server.url).get('/typed', { searchParams: { type: 'application/xml', body: unsafeXml } }) as Document;

		expect(document_.nodeType).toBe(9);
		expect(document_.querySelector('item')?.textContent).toBe('value');
		expect(document_.querySelector('item')?.hasAttribute('onload')).toBe(false);
		expect(document_.querySelector('script')).toBeNull();
	});

	describe('with a mocked DOM handler module', () => {
		beforeEach(() => { vi.resetModules() });

		it('does not load the DOM module for non-DOM responses', async () => {
			let loads = 0;
			vi.doMock('../src/dom/handlers.js', async (importOriginal) => {
				loads++;

				return importOriginal();
			});
			const api = new (await importFreshTransportr())(server.url);

			await api.get('/json');
			await api.get('/text');
			await api.getJson('/json');
			expect(loads).toBe(0);

			await api.get('/html');
			expect(loads).toBe(1);
		});

		it('rejects once without parsing or reporting success when the DOM module fails to load', async () => {
			vi.doMock('../src/dom/handlers.js', () => { throw new Error('chunk load failed') });
			const api = new (await importFreshTransportr())(server.url);
			const success = vi.fn();
			const complete = vi.fn();
			api.register('success', success);
			api.register('complete', complete);

			await expect(api.get('/html')).rejects.toMatchObject({ name: 'HttpError', statusCode: 500 });

			expect(success).not.toHaveBeenCalled();
			expect(complete).toHaveBeenCalledTimes(1);

			// A failed load is not cached, so a later response retries it.
			vi.doUnmock('../src/dom/handlers.js');
			await expect(api.get('/html')).resolves.toHaveProperty('nodeType', 9);
		});

		it('rejects an abort during the DOM module load without late parsing', async () => {
			let markLoading!: () => void;
			const loading = new Promise<void>((resolve) => { markLoading = resolve });
			let release!: () => void;
			const gate = new Promise<void>((resolve) => { release = resolve });
			const parse = vi.fn();
			vi.doMock('../src/dom/handlers.js', async (importOriginal) => {
				markLoading();
				await gate;

				return { ...await importOriginal<DomHandlersModule>(), handleHtml: parse };
			});
			const api = new (await importFreshTransportr())(server.url);
			const success = vi.fn();
			api.register('success', success);
			const controller = new AbortController();

			const request = api.get('/html', { signal: controller.signal });
			await loading;
			controller.abort();

			await expect(request).rejects.toMatchObject({ name: 'HttpError', statusCode: 499 });

			release();
			await gate;
			await new Promise((resolve) => setTimeout(resolve, 10));

			expect(parse).not.toHaveBeenCalled();
			expect(success).not.toHaveBeenCalled();
		});
	});

	describe('content-type handler registry', () => {
		it('lets a registered HTML handler override the built-in until it is unregistered', async () => {
			const api = new Transportr(server.url);
			Transportr.registerContentTypeHandler('text/html', async (response) => `custom:${(await response.text()).length > 0}`);

			try {
				await expect(api.get('/html')).resolves.toBe('custom:true');
			} finally {
				expect(Transportr.unregisterContentTypeHandler('text/html')).toBe(true);
			}

			await expect(api.get('/html')).resolves.toHaveProperty('nodeType', 9);
		});

		it('falls back to the text decoder when the built-in HTML handler is unregistered', async () => {
			const api = new Transportr(server.url);
			await expect(api.get('/html')).resolves.toHaveProperty('nodeType', 9);
			expect(Transportr.unregisterContentTypeHandler('text/html')).toBe(true);

			try {
				await expect(api.get('/html')).resolves.toEqual(expect.stringContaining('<h1 id="heading">'));
			} finally {
				Transportr.registerContentTypeHandler('text/html', lazyHandleHtml);
			}
		});

		it('does not register handlers when the /dom entry is imported', async () => {
			vi.resetModules();
			const FreshTransportr = await importFreshTransportr();
			await import('../src/dom.js');

			expect(FreshTransportr.unregisterContentTypeHandler('text/html')).toBe(true);
			expect(FreshTransportr.unregisterContentTypeHandler('text/html')).toBe(false);
		});
	});
});
