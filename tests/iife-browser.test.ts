/**
 * Loads the self-contained IIFE build as a classic script in Chromium and verifies that plain `get()`
 * decodes HTML and XML into sanitized Documents with every lazy module inlined. Requires a prior `pnpm build`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { commands } from 'vitest/browser';
import type { Transportr } from '../src/transportr.js';

type IifeGlobals = { Transportr?: typeof Transportr, isHttpError?: unknown, safe?: unknown };

describe('IIFE build (browser)', () => {
	const globals = globalThis as typeof globalThis & IifeGlobals;
	const mockFetch = vi.fn();
	let script: HTMLScriptElement;
	let api: Transportr;

	beforeAll(async () => {
		script = document.createElement('script');
		script.textContent = await commands.readFile('dist/iife/transportr.js');
		document.head.append(script);

		if (globals.Transportr === undefined) { throw new Error('The IIFE build did not define globalThis.Transportr') }
		api = new globals.Transportr('https://example.com');
	});

	afterAll(() => {
		script.remove();
		delete globals.Transportr;
		delete globals.isHttpError;
		delete globals.safe;
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		mockFetch.mockReset();
	});

	it('decodes HTML into a sanitized Document', async () => {
		vi.stubGlobal('fetch', mockFetch);
		mockFetch.mockResolvedValue(new Response('<p onclick="steal()">Hi</p><script>alert(1)</script>', { headers: { 'Content-Type': 'text/html' } }));

		const document_ = await api.get('/page') as Document;

		expect(document_).toBeInstanceOf(Document);
		expect(document_.querySelector('p')?.textContent).toBe('Hi');
		expect(document_.querySelector('p')?.hasAttribute('onclick')).toBe(false);
		expect(document_.querySelector('script')).toBeNull();
	});

	it('decodes XML into a sanitized Document', async () => {
		vi.stubGlobal('fetch', mockFetch);
		mockFetch.mockResolvedValue(new Response('<catalog><name onclick="steal()">Miles Davis</name><script>alert(1)</script></catalog>', { headers: { 'Content-Type': 'application/xml' } }));

		const document_ = await api.get('/catalog.xml') as Document;

		expect(document_).toBeInstanceOf(Document);
		expect(document_.querySelector('name')?.textContent).toBe('Miles Davis');
		expect(document_.querySelector('name')?.hasAttribute('onclick')).toBe(false);
		expect(document_.querySelector('script')).toBeNull();
	});
});
