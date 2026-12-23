/**
 * Browser-environment tests for response handlers that depend on a real HTML parser.
 *
 * These tests run in Chromium via Playwright and validate DOMPurify behaviour with
 * the browser's native HTML parser. jsdom is intentionally permissive and does not
 * reproduce the way Chrome/Firefox handle top-level script elements inside
 * DocumentFragments — making it unsuitable for verifying bypass preset correctness.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomTransportr } from '../src/dom.js';
import { Transportr } from '../src/transportr.js';
import { ContentType } from '../src/content-type.js';
import { handleCss, handleImage, handleScript } from '../src/dom/handlers.js';

describe('Response Handlers (browser)', () => {
	const transportr = new DomTransportr('https://example.com');
	const mockFetch = vi.fn();

	beforeEach(() => {
		vi.stubGlobal('fetch', mockFetch);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		mockFetch.mockReset();
	});

	describe('getHtmlFragment — sanitizePreset', () => {
		it('should strip script tags by default (strict preset)', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p>Hello</p><script>alert("XSS")</script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test') as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			expect(fragment.querySelector('p')?.textContent).toBe('Hello');
			expect(fragment.querySelector('script')).toBeNull();
		});

		it('should preserve a script-only fragment when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<script>window.__transportr = true;</script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const script = fragment.querySelector('script');
			expect(script).not.toBeNull();
			expect(script?.textContent).toContain('window.__transportr = true;');
		});

		it('should preserve a leading script tag when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<script src="/bootstrap.js"></script><p>Hello</p>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const script = fragment.querySelector('script');
			expect(script).not.toBeNull();
			expect(script?.getAttribute('src')).toBe('/bootstrap.js');
			expect(fragment.querySelector('p')?.textContent).toBe('Hello');
		});

		it('should preserve a trailing script alongside other elements when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p>Hello</p><script src="/app.js" type="text/javascript"></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const script = fragment.querySelector('script');
			expect(script).not.toBeNull();
			expect(script?.getAttribute('src')).toBe('/app.js');
			expect(script?.getAttribute('type')).toBe('text/javascript');
		});

		it('should preserve inline event handlers when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p onclick="handleClick()">Hello</p><script src="/app.js"></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			// Full bypass — event handlers are preserved along with scripts
			expect(fragment.querySelector('p')?.getAttribute('onclick')).toBe('handleClick()');
			expect(fragment.querySelector('script')).not.toBeNull();
		});

		it('should preserve multiple scripts in a fragment when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<script src="/a.js"></script><script src="/b.js"></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const scripts = fragment.querySelectorAll('script');
			expect(scripts).toHaveLength(2);
			expect(scripts[0]?.getAttribute('src')).toBe('/a.js');
			expect(scripts[1]?.getAttribute('src')).toBe('/b.js');
		});

		it('should preserve script templates with non-JS type when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<script id="tmpl" type="text/x-jquery-tmpl"><div class="row">{{each items}}<span>${$value}</span>{{/each}}</div></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const script = fragment.querySelector('#tmpl');
			expect(script).not.toBeNull();
			expect(script?.getAttribute('type')).toBe('text/x-jquery-tmpl');
			expect(script?.textContent).toContain('each items');
		});

		it('should preserve template scripts without bypass when sanitization policy enables preserveTemplateScripts', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p onclick="run()">Hello</p><script id="tmpl" type="text/x-jquery-tmpl"><div>{{each items}}<span>${$value}</span>{{/each}}</div></script><script>alert("XSS")</script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', {
				sanitization: {
					preserveTemplateScripts: true
				}
			}) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			expect(fragment.querySelector('p')?.getAttribute('onclick')).toBeNull();
			expect(fragment.querySelectorAll('script')).toHaveLength(1);
			expect(fragment.querySelector('#tmpl')?.getAttribute('type')).toBe('text/x-jquery-tmpl');
		});

		it('should preserve script with async and defer attributes when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<script src="/bundle.js" async defer></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const script = fragment.querySelector('script');
			expect(script).not.toBeNull();
			expect(script?.hasAttribute('async')).toBe(true);
			expect(script?.hasAttribute('defer')).toBe(true);
		});

		it('should respect sanitizePreset from instance defaults', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<script>window.__fromInstance = true;</script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const client = new DomTransportr('https://example.com', { sanitizePreset: 'bypass' });
			const fragment = await client.getHtmlFragment('/test') as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			const script = fragment.querySelector('script');
			expect(script).not.toBeNull();
			expect(script?.textContent).toContain('window.__fromInstance = true;');
		});

		it('should allow per-request sanitizePreset to override instance default', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p>Hello</p><script src="/bundle.js"></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const client = new DomTransportr('https://example.com', { sanitizePreset: 'bypass' });
			const fragment = await client.getHtmlFragment('/test', { sanitizePreset: 'strict' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			expect(fragment.querySelector('script')).toBeNull();
			expect(fragment.querySelector('p')?.textContent).toBe('Hello');
		});

		it('should bypass sanitization when sanitizePreset is bypass', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p onclick="run()">Hello</p><script src="/preset.js"></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const fragment = await transportr.getHtmlFragment('/test', { sanitizePreset: 'bypass' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			expect(fragment.querySelector('p')?.getAttribute('onclick')).toBe('run()');
			expect(fragment.querySelector('script')?.getAttribute('src')).toBe('/preset.js');
		});

		it('should prioritize per-request sanitizePreset over instance sanitizePreset', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<p>Hello</p><script src="/app.js"></script>',
				{ headers: { 'Content-Type': ContentType.HTML } }
			));

			const client = new DomTransportr('https://example.com', { sanitizePreset: 'bypass' });
			const fragment = await client.getHtmlFragment('/test', { sanitizePreset: 'strict' }) as DocumentFragment;

			expect(fragment).toBeInstanceOf(DocumentFragment);
			expect(fragment.querySelector('script')).toBeNull();
		});
	});

	// jsdom never fetches subresources, so `<script>`, `<link>` and `<img>` built from object URLs
	// never emit load/error events there. Only a real browser can exercise these success paths.
	describe('resource-loading handlers', () => {
		const originalCreateObjectURL = URL.createObjectURL;
		const originalRevokeObjectURL = URL.revokeObjectURL;
		let revokedURLs: string[];

		beforeEach(() => { revokedURLs = [] });

		afterEach(() => {
			for (const link of document.head.querySelectorAll('link[rel="stylesheet"]')) { link.remove() }
			Reflect.deleteProperty(globalThis, '__transportrScriptRan');
			URL.createObjectURL = originalCreateObjectURL;
			URL.revokeObjectURL = originalRevokeObjectURL;
		});

		const mockObjectURL = (): void => {
			URL.createObjectURL = vi.fn((blob: Blob) => originalCreateObjectURL.call(URL, blob));
			URL.revokeObjectURL = vi.fn((url: string) => {
				revokedURLs.push(url);
				originalRevokeObjectURL.call(URL, url);
			});
		};

		it('should execute the script and remove the injected element', async () => {
			mockFetch.mockResolvedValue(new Response(
				'globalThis.__transportrScriptRan = true;',
				{ headers: { 'Content-Type': ContentType.JAVA_SCRIPT } }
			));

			await transportr.getScript('/script.js');

			expect(Reflect.get(globalThis, '__transportrScriptRan')).toBe(true);
			expect(document.head.querySelector('script[src^="blob:"]')).toBeNull();
		});

		it('should apply the stylesheet to the document', async () => {
			mockFetch.mockResolvedValue(new Response(
				'body { color: rgb(1, 2, 3); }',
				{ headers: { 'Content-Type': ContentType.CSS } }
			));

			await transportr.getStylesheet('/style.css');

			expect(getComputedStyle(document.body).color).toBe('rgb(1, 2, 3)');
		});

		it('should resolve to a decoded image element', async () => {
			// A real 1x1 transparent PNG.
			const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0));
			mockFetch.mockResolvedValue(new Response(png, { headers: { 'Content-Type': ContentType.PNG } }));

			const image = await transportr.getImage('/image.png') as HTMLImageElement;

			expect(image).toBeInstanceOf(HTMLImageElement);
			expect(image.naturalWidth).toBe(1);
			expect(image.naturalHeight).toBe(1);
		});

		it('should decode an image through the root entry without the /dom conveniences', async () => {
			const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0));
			mockFetch.mockResolvedValue(new Response(png, { headers: { 'Content-Type': ContentType.PNG } }));

			const image = await new Transportr('https://example.com').get('/image.png');

			expect(image).toBeInstanceOf(HTMLImageElement);
			expect((image as HTMLImageElement).naturalWidth).toBe(1);
		});

		it('should reject when the payload cannot be decoded as an image', async () => {
			mockFetch.mockResolvedValue(new Response('not an image', { headers: { 'Content-Type': ContentType.PNG } }));

			await expect(transportr.getImage('/image.png')).rejects.toMatchObject({ cause: { message: 'Image failed to load' } });
		});

		it('should retain a loaded stylesheet until explicitly disposed', async () => {
			mockObjectURL();
			let insertedLink: HTMLLinkElement | undefined;
			const appendChild = Element.prototype.appendChild;
			vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
				insertedLink = node as HTMLLinkElement;
				return appendChild.call(document.head, node);
			});
			const response = new Response('body { color: red; }', { headers: { 'Content-Type': ContentType.CSS } });
			const loading = handleCss(response);
			const link = await loading;

			expect(insertedLink).toBe(link);
			expect(link.isConnected).toBe(true);
			link.dispose();
			expect(link.isConnected).toBe(false);
			expect(revokedURLs.length).toBeGreaterThanOrEqual(1);
		});

		it('should apply stylesheet resource attributes and make disposal idempotent', async () => {
			mockObjectURL();
			let insertedLink: HTMLLinkElement | undefined;
			const appendChild = Element.prototype.appendChild;
			vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
				insertedLink = node as HTMLLinkElement;
				const result = appendChild.call(document.head, node);
				insertedLink.dispatchEvent(new Event('load'));
				return result;
			});

			const link = await handleCss(new Response('body {}'), {
				nonce: 'style-nonce',
				integrity: 'sha256-test',
				crossOrigin: 'anonymous',
				referrerPolicy: 'no-referrer'
			});

			expect(link.nonce).toBe('style-nonce');
			expect(link.integrity).toBe('sha256-test');
			expect(link.crossOrigin).toBe('anonymous');
			expect(link.referrerPolicy).toBe('no-referrer');
			link.dispose();
			link.dispose();
			expect(link.isConnected).toBe(false);
			expect(revokedURLs).toHaveLength(1);
		});

		it('should reject and remove a failed script with listeners released', async () => {
			mockObjectURL();
			const appendChild = Element.prototype.appendChild;
			vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
				URL.revokeObjectURL((node as HTMLScriptElement).src);
				return appendChild.call(document.head, node);
			});
			const loading = handleScript(new Response('throw new Error()', { headers: { 'Content-Type': ContentType.JAVA_SCRIPT } }));
		await expect(loading).rejects.toThrow('Script failed to load');
			const script = document.head.querySelector('script[src^="blob:"]') as HTMLScriptElement | null;

			expect(script).toBeNull();
			expect(revokedURLs.length).toBeGreaterThanOrEqual(1);
		});

		it('should settle an image loader on abort and release its listeners', async () => {
			const controller = new AbortController();
			const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0));
			const loading = handleImage(new Response(png, { headers: { 'Content-Type': ContentType.PNG } }), { signal: controller.signal });
			controller.abort();

			await expect(loading).rejects.toBeInstanceOf(DOMException);
			await expect(loading).rejects.toMatchObject({ name: 'AbortError' });
			expect(revokedURLs).toHaveLength(0);
		});

		it('should reject promptly and revoke the URL when Image is unavailable', async () => {
			mockObjectURL();
			const imageConstructor = window.Image;
			Object.defineProperty(window, 'Image', { value: undefined, configurable: true });
			try {
				await expect(handleImage(new Response(new Blob(['image'])))).rejects.toThrow();
				expect(revokedURLs).toHaveLength(1);
			} finally {
				Object.defineProperty(window, 'Image', { value: imageConstructor, configurable: true });
			}
		});

		it('should apply trusted CSP attributes to script loaders', async () => {
			mockObjectURL();
			let insertedScript: HTMLScriptElement | undefined;
			const appendChild = Element.prototype.appendChild;
			vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
				insertedScript = node as HTMLScriptElement;
				return appendChild.call(document.head, node);
			});
			const loading = handleScript(new Response('globalThis.__transportrScriptRan = true;'), {
				nonce: 'trusted-nonce',
				integrity: 'sha256-8QErwmk1laTOu+37fKQW6cUBuyrGtJ2b8hWYV5QtRyQ=',
				crossOrigin: 'anonymous',
				referrerPolicy: 'no-referrer'
			});
			await vi.waitFor(() => expect(insertedScript).toBeDefined());
			const script = insertedScript!;
			expect(script.nonce).toBe('trusted-nonce');
			expect(script.integrity).toBe('sha256-8QErwmk1laTOu+37fKQW6cUBuyrGtJ2b8hWYV5QtRyQ=');
			expect(script.crossOrigin).toBe('anonymous');
			expect(script.referrerPolicy).toBe('no-referrer');
			await loading;
		});

		it('should pass request resource attributes to the stylesheet loader', async () => {
			mockFetch.mockResolvedValue(new Response('body { color: rgb(4, 5, 6); }', { headers: { 'Content-Type': ContentType.CSS } }));

			const link = await transportr.getStylesheet('/style.css', { elementAttributes: { nonce: 'request-nonce', referrerPolicy: 'no-referrer' } });

			expect(link).toBeInstanceOf(HTMLLinkElement);
			expect(link!.nonce).toBe('request-nonce');
			expect(link!.referrerPolicy).toBe('no-referrer');
			link!.dispose();
			expect(link!.isConnected).toBe(false);
		});

		it('should settle a resource loader when the request is aborted after the response arrives', async () => {
			const controller = new AbortController();
			const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0));
			mockFetch.mockResolvedValue(new Response(png, { headers: { 'Content-Type': ContentType.PNG } }));
			URL.createObjectURL = vi.fn((blob: Blob) => {
				controller.abort();
				return originalCreateObjectURL.call(URL, blob);
			});

			await expect(transportr.getImage('/image.png', { signal: controller.signal })).rejects.toMatchObject({ cause: { name: 'AbortError' } });
		});
	});

	describe('getXml', () => {
		it('should preserve the XML vocabulary while stripping dangerous nodes', async () => {
			mockFetch.mockResolvedValue(new Response(
				'<?xml version="1.0" encoding="UTF-8"?><catalog xmlns="urn:example:catalog"><artist id="1" ref="a"><name>Miles Davis</name></artist><script>alert("XSS")</script><note onclick="alert(1)">hi</note></catalog>',
				{ headers: { 'Content-Type': ContentType.XML } }
			));

			const document_ = await transportr.getXml('/catalog.xml') as Document;

			expect(document_.querySelector('parsererror')).toBeNull();
			expect(document_.documentElement.nodeName).toBe('catalog');
			expect(document_.documentElement.namespaceURI).toBe('urn:example:catalog');
			expect(document_.querySelector('artist')?.getAttribute('ref')).toBe('a');
			expect(document_.querySelector('name')?.textContent).toBe('Miles Davis');
			expect(document_.querySelector('script')).toBeNull();
			expect(document_.querySelector('note')?.getAttribute('onclick')).toBeNull();
		});
	});
});
