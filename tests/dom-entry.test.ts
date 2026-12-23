import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { DomTransportr, fragment, html, image, script, stylesheet, xml } from '../src/dom.js';
import { startTestServer, type TestServer } from './scripts/server.js';

const scriptedHtml = '<p>Hi</p><script>globalThis.__ran = true</script>';

describe('/dom entry', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });

	afterEach(() => {
		server.reset();
		Transportr.clearHooks();
		Transportr.unregisterAll();
		vi.restoreAllMocks();
	});

	/**
	 * Returns the Accept header of the most recent request the test server received.
	 * @returns The recorded Accept header.
	 */
	const lastAccept = (): string | undefined => server.requests.at(-1)?.headers.accept;

	describe('DomTransportr conveniences', () => {
		it('returns the parsed Document, a selected element, or null', async () => {
			const dom = new DomTransportr(server.url);

			await expect(dom.getHtml('/html')).resolves.toHaveProperty('nodeType', 9);
			expect((await dom.getHtml('/html', {}, '#heading'))?.textContent).toBe('Transportr');
			await expect(dom.getHtml('/html', {}, '')).resolves.toHaveProperty('nodeType', 9);
			await expect(dom.getHtml('/html', {}, '#missing')).resolves.toBeNull();
			expect(lastAccept()).toBe('text/html');
		});

		it('returns the parsed DocumentFragment, a selected element, or null', async () => {
			const dom = new DomTransportr(server.url);

			await expect(dom.getHtmlFragment('/html')).resolves.toHaveProperty('nodeType', 11);
			expect((await dom.getHtmlFragment('/html', {}, '#heading'))?.textContent).toBe('Transportr');
			await expect(dom.getHtmlFragment('/html', {}, '')).resolves.toHaveProperty('nodeType', 11);
			await expect(dom.getHtmlFragment('/html', {}, '#missing')).resolves.toBeNull();
		});

		it('applies instance sanitization defaults with per-request precedence', async () => {
			const dom = new DomTransportr(server.url, { sanitizePreset: 'bypass' });
			const searchParams = { type: 'text/html', body: scriptedHtml };

			expect((await dom.getHtmlFragment('/typed', { searchParams })).querySelector('script')).not.toBeNull();
			expect((await dom.getHtmlFragment('/typed', { searchParams, sanitizePreset: 'strict' })).querySelector('script')).toBeNull();
		});

		it('reports its own string tag', () => {
			expect(Object.prototype.toString.call(new DomTransportr(server.url))).toBe('[object DomTransportr]');
		});
	});

	describe('explicit parsers', () => {
		it('decode any instance response with .as() and request the matching type', async () => {
			const api = new Transportr(server.url);

			await expect(api.get('/html').as(html())).resolves.toHaveProperty('nodeType', 9);
			expect(lastAccept()).toBe('text/html');

			await expect(api.get('/html').as(fragment())).resolves.toHaveProperty('nodeType', 11);
			expect(lastAccept()).toBe('text/html');

			const catalog = await api.get('/xml').as(xml());
			expect(catalog.querySelector('name')?.textContent).toBe('Miles Davis');
			expect(lastAccept()).toBe('application/xml');
		});

		it('apply the requested sanitization policy', async () => {
			const api = new Transportr(server.url);
			const searchParams = { type: 'text/html', body: scriptedHtml };

			expect((await api.get('/typed', { searchParams }).as(fragment())).querySelector('script')).toBeNull();
			expect((await api.get('/typed', { searchParams }).as(fragment('bypass'))).querySelector('script')).not.toBeNull();
			expect((await api.get('/typed', { searchParams }).as(fragment({ allowScripts: true }))).querySelector('script')).not.toBeNull();
		});

		it('expose the resource loaders with their Accept media ranges', () => {
			expect([ script().accept, stylesheet().accept, image().accept ]).toEqual([ 'text/javascript', 'text/css', 'image/*' ]);
		});
	});

	describe('shared global state', () => {
		it('runs global events and hooks registered through either class', async () => {
			const rootSuccess = vi.fn();
			const domSuccess = vi.fn();
			const beforeRequest = vi.fn();
			Transportr.register('success', rootSuccess);
			DomTransportr.register('success', domSuccess);
			DomTransportr.addHooks({ beforeRequest: [ beforeRequest ] });

			await new DomTransportr(server.url).getJson('/json');
			await new Transportr(server.url).getJson('/json');

			expect(rootSuccess).toHaveBeenCalledTimes(2);
			expect(domSuccess).toHaveBeenCalledTimes(2);
			expect(beforeRequest).toHaveBeenCalledTimes(2);
		});

		it('aborts DomTransportr requests with Transportr.abortAll() and vice versa', async () => {
			const domRequest = new DomTransportr(server.url).get('/delay/1000');
			const rootRequest = new Transportr(server.url).get('/delay/1000');
			await vi.waitFor(() => { expect(server.requests).toHaveLength(2) });

			Transportr.abortAll();
			await expect(domRequest).rejects.toMatchObject({ statusCode: 499 });
			await expect(rootRequest).rejects.toMatchObject({ statusCode: 499 });

			const laterRootRequest = new Transportr(server.url).get('/delay/1000');
			DomTransportr.abortAll();
			await expect(laterRootRequest).rejects.toMatchObject({ statusCode: 499 });
		});

		it('deduplicates identical requests across both classes', async () => {
			const results = await Promise.all([
				new Transportr(server.url).get('/delay/30', { dedupe: true, credentials: 'omit' }).json(),
				new DomTransportr(server.url).get('/delay/30', { dedupe: true, credentials: 'omit' }).json()
			]);

			expect(results).toEqual([ { delayed: 30 }, { delayed: 30 } ]);
			expect(server.requests.filter(({ pathname }) => pathname === '/delay/30')).toHaveLength(1);
		});
	});
});
