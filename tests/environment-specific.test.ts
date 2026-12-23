import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DomTransportr } from '../src/dom.js';
import { HttpError } from '../src/http-error.js';
import { startTestServer, type TestServer } from './scripts/server.js';

const execFileAsync = promisify(execFile);

describe('Environment-specific method behavior in Node.js', () => {
	let server: TestServer;
	let transportr: DomTransportr;

	beforeAll(async () => {
		server = await startTestServer();
		transportr = new DomTransportr(server.url);
	});

	afterAll(async () => { await server.close() });

	afterEach(() => { server.reset() });

	describe('DOM-specific methods should work in Node.js via JSDOM', () => {
		it('should parse an HTML document with its content intact', async () => {
			const document_ = await transportr.getHtml('/html') as Document;

			expect(document_.nodeType).toBe(9);
			expect(document_.title).toBe('Test Page');
			expect(document_.querySelector('#heading')?.textContent).toBe('Transportr');
			expect(document_.querySelector('.content')?.textContent).toBe('Hello');
		});

		it('should strip scripts and inline event handlers under the default sanitization policy', async () => {
			const document_ = await transportr.getHtml('/html') as Document;

			expect(document_.querySelectorAll('script')).toHaveLength(0);
			expect(document_.querySelector('#clickable')?.getAttribute('onclick')).toBeNull();
		});

		it('should parse an HTML fragment with its content intact', async () => {
			const fragment = await transportr.getHtmlFragment('/html') as DocumentFragment;

			expect(fragment.nodeType).toBe(11);
			expect(fragment.querySelector('#heading')?.textContent).toBe('Transportr');
			expect(fragment.querySelectorAll('script')).toHaveLength(0);
		});

		it('should parse an XML document with its elements and attributes intact', async () => {
			const document_ = await transportr.getXml('/xml') as Document;

			expect(document_.nodeType).toBe(9);
			expect(document_.documentElement.nodeName).toBe('catalog');
			expect(document_.querySelector('artist')?.getAttribute('id')).toBe('1');
			expect(document_.querySelector('name')?.textContent).toBe('Miles Davis');
		});
	});

	describe('Resource-loading methods propagate HTTP errors', () => {
		// JSDOM does not fetch subresources, so `<script>`, `<link>` and `<img>` never emit
		// load/error events. The success paths for these handlers are covered by the browser project.
		it('should reject with an HttpError when the script resource is missing', async () => {
			await expect(transportr.getScript('/status/404')).rejects.toThrow(HttpError);
			await expect(transportr.getScript('/status/404')).rejects.toMatchObject({ statusCode: 404 });
		});

		it('should reject with an HttpError when the stylesheet resource is missing', async () => {
			await expect(transportr.getStylesheet('/status/404')).rejects.toMatchObject({ statusCode: 404 });
		});

		it('should reject with an HttpError when the image resource is missing', async () => {
			await expect(transportr.getImage('/status/404')).rejects.toMatchObject({ statusCode: 404 });
		});
	});

	describe('Environment detection functions', () => {
		it('should dispatch the native timeout event in a fresh Node child process', async () => {
			const { stdout } = await execFileAsync(process.execPath, [ '--input-type=module', '-e', `
				const signal = AbortSignal.timeout(25);
				await new Promise(resolve => {
					signal.addEventListener('abort', resolve, { once: true });
					setTimeout(resolve, 100);
				});
				console.log(JSON.stringify({ aborted: signal.aborted, reason: signal.reason.name }));
			` ], { cwd: process.cwd(), timeout: 5000 });

			const result = JSON.parse(stdout.trim()) as { aborted: boolean; reason: string };
			expect(result).toEqual({ aborted: true, reason: 'TimeoutError' });
		});

		it('should keep the lazy JSDOM context private in Node.js', () => {
			expect(Reflect.get(globalThis, 'window')).toBeUndefined();
			expect(Reflect.get(globalThis, 'document')).toBeUndefined();
			expect(Reflect.get(globalThis, 'DOMParser')).toBeUndefined();
			expect(Reflect.get(globalThis, 'DocumentFragment')).toBeUndefined();
		});

		it('should not expose the private JSDOM Image constructor globally', () => {
			expect(Reflect.get(globalThis, 'Image')).toBeUndefined();
		});
	});

	describe('Response handler environment checks', () => {
		it('should handle text/plain content type in Node.js', async () => {
			await expect(transportr.get('/text')).resolves.toBe('hello');
		});

		it('should handle application/json content type in Node.js', async () => {
			await expect(transportr.get('/json')).resolves.toEqual({ id: '1', firstName: 'Miles', lastName: 'Davis' });
		});

		it('should handle application/octet-stream content type in Node.js', async () => {
			const stream = await transportr.get('/binary') as ReadableStream<Uint8Array>;

			expect(stream).toBeInstanceOf(ReadableStream);

			const bytes: number[] = [];
			for await (const chunk of stream) { bytes.push(...chunk) }

			expect(bytes).toEqual([ 1, 2, 3 ]);
		});

		it('should select the handler from the response content type rather than the request path', async () => {
			// `/echo` has no file extension yet still returns JSON because the handler is content-type driven.
			await expect(transportr.get('/echo?id=7')).resolves.toMatchObject({ query: { id: '7' } });
		});
	});
});
