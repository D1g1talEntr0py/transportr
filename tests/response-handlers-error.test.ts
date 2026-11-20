import { beforeEach, describe, expect, it, vi } from 'vitest';

// This file tests the domReady error path in response-handlers.ts.
// It must run in a Node.js environment where `document` is not globally available,
// and where jsdom is mocked to fail so we can test the catch() branch.

const jsdomMock = vi.hoisted(() => ({ fail: true }));

vi.mock('jsdom', () => {
	if (jsdomMock.fail) { throw new Error('Cannot find module "jsdom"') }

	return {
		JSDOM: class {
			window = { document: {}, DOMParser: class {}, NodeFilter: {} };
		}
	};
});

describe('response-handlers domReady error path', () => {
	beforeEach(() => {
		jsdomMock.fail = true;
		vi.resetModules();
	});

	it('should throw a helpful error when jsdom is unavailable in Node.js', async () => {
		// Temporarily remove DOM globals to simulate a bare Node.js environment.
		const savedDocument = globalThis.document;
		const savedDOMParser = globalThis.DOMParser;
		const savedDocumentFragment = globalThis.DocumentFragment;

		try {
			delete (globalThis as any).document;
			delete (globalThis as any).DOMParser;
			delete (globalThis as any).DocumentFragment;

			// Re-import with fresh module state (vi.mock above will intercept jsdom import)
			const { handleHtml } = await import('../src/response-handlers.js');

			await expect(
				handleHtml(new Response('<p>test</p>', { headers: { 'content-type': 'text/html' } }))
			).rejects.toThrow('jsdom is required for HTML/XML/DOM features in Node.js environments');
		} finally {
			if (savedDocument !== undefined) { globalThis.document = savedDocument }
			if (savedDOMParser !== undefined) { globalThis.DOMParser = savedDOMParser }
			if (savedDocumentFragment !== undefined) { globalThis.DocumentFragment = savedDocumentFragment }
		}
	});

	it('should reject browser-only loaders promptly in Node even when private jsdom is available', async () => {
		jsdomMock.fail = false;
		vi.resetModules();
		const { handleCss, handleImage, handleScript } = await import('../src/response-handlers.js');
		const response = new Response('body {}');

		await expect(handleScript(response)).rejects.toThrow('Script loading is only supported in a browser environment');
		await expect(handleCss(new Response('body {}'))).rejects.toThrow('Stylesheet loading is only supported in a browser environment');
		await expect(handleImage(new Response('image'))).rejects.toThrow('Image loading is only supported in a browser environment');
	});
});
