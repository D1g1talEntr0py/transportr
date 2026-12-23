import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MediaType } from '@d1g1tal/media-type';
import { Transportr } from '../src/transportr.js';
import { startTestServer, type TestServer } from './scripts/server.js';

describe('MediaType Caching Optimization', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });

	afterEach(() => {
		server.reset();
		vi.restoreAllMocks();
	});

	it('should cache parsed MediaType instances to avoid redundant parsing', async () => {
		const transportr = new Transportr(server.url);
		const parseSpy = vi.spyOn(MediaType, 'parse');

		await transportr.get('/json');
		const callsAfterFirst = parseSpy.mock.calls.length;

		await transportr.get('/json');

		expect(parseSpy.mock.calls.length).toBe(callsAfterFirst);
	});

	it('should handle sequential requests efficiently', async () => {
		const transportr = new Transportr(server.url);
		const parseSpy = vi.spyOn(MediaType, 'parse');

		for (let i = 0; i < 5; i++) { await transportr.get('/json') }

		// The exact content type is already in the pre-populated cache, so nothing needs parsing.
		expect(parseSpy.mock.calls.length).toBeLessThanOrEqual(1);
	});

	it('should invalidate cached handler resolution when a public handler is registered', async () => {
		const contentType = 'application/x-cache-invalidation';
		const transportr = new Transportr(server.url);
		const handler = async (response: Response): Promise<string> => `custom:${await response.text()}`;
		vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('payload', { headers: { 'content-type': contentType } }));

		try {
			await expect(transportr.get('/json')).resolves.toBeUndefined();

			Transportr.registerContentTypeHandler(contentType, handler);
			await expect(transportr.get('/json')).resolves.toBe('custom:payload');
		} finally {
			Transportr.unregisterContentTypeHandler(contentType);
		}
	});

	describe('content-type resolution characterization', () => {
		/**
		 * Describes a decoded result compactly so each case can assert the decoder that was chosen.
		 * @param value The decoded response value.
		 * @returns A short label of the decoded kind and content.
		 */
		const describeResult = (value: unknown): string => {
			if (value === undefined) { return 'undefined' }
			if (typeof value === 'string') { return `text:${value}` }
			if (value instanceof ReadableStream) { return 'stream' }
			if ((value as Partial<Document>).nodeType === 9) { return `document:${(value as Document).documentElement.nodeName}` }

			return `json:${JSON.stringify(value)}`;
		};

		it.each([
			[ 'application/json', 'json:{"a":1}' ],
			[ 'application/json; charset=utf-8', 'json:{"a":1}' ],
			[ 'application/json;charset=utf-8', 'json:{"a":1}' ],
			[ 'APPLICATION/JSON', 'json:{"a":1}' ],
			[ 'application/vnd.api+json', 'json:{"a":1}' ],
			[ 'application/problem+json; charset=utf-8', 'json:{"a":1}' ],
			[ 'application/json;', 'json:{"a":1}' ],
			[ 'application/json; charset="utf-8', 'json:{"a":1}' ],
			[ 'application/json; =broken', 'json:{"a":1}' ],
			[ 'text/json', 'text:{"a":1}' ],
			[ 'text/plain', 'text:{"a":1}' ],
			[ 'text/csv', 'text:{"a":1}' ],
			[ 'text/x-custom; foo=bar', 'text:{"a":1}' ],
			[ 'text/plain;;;', 'text:{"a":1}' ],
			[ 'text/*', 'text:{"a":1}' ],
			[ 'text/xml', 'text:<root/>' ],
			[ 'application/atom+xml', 'document:root' ],
			[ 'text/html; charset=utf-8', 'document:HTML' ],
			[ 'application/octet-stream', 'stream' ],
			[ 'application/pdf', 'undefined' ],
			[ 'multipart/form-data; boundary=x', 'undefined' ],
			[ 'application/x-www-form-urlencoded', 'undefined' ],
			[ '*/*', 'undefined' ],
			[ 'application/', 'undefined' ],
			[ 'json', 'undefined' ],
			[ '/json', 'undefined' ],
			[ 'application/json garbage', 'undefined' ],
			[ 'application/json, text/plain', 'undefined' ],
			[ 'text/plain, application/json', 'undefined' ]
		])('decodes Content-Type %j as %s', async (type, expected) => {
			const body = type.includes('xml') ? '<root/>' : type.includes('html') ? '<p>x</p>' : '{"a":1}';
			const result = await new Transportr(server.url).get('/typed', { searchParams: { type, body } });

			expect(describeResult(result)).toBe(expected);
		});

		it('resolves a missing Content-Type to undefined', async () => {
			await expect(new Transportr(server.url).get('/no-content-type')).resolves.toBeUndefined();
		});

		it('parses an unresolvable Content-Type only once', async () => {
			const transportr = new Transportr(server.url);
			const searchParams = { type: 'application/x-characterization-unresolved', body: 'x' };
			const parseSpy = vi.spyOn(MediaType, 'parse');

			await expect(transportr.get('/typed', { searchParams })).resolves.toBeUndefined();
			await expect(transportr.get('/typed', { searchParams })).resolves.toBeUndefined();

			expect(parseSpy.mock.calls.filter(([ value ]) => value === searchParams.type)).toHaveLength(1);
		});

		it('parses a malformed Content-Type only once', async () => {
			const transportr = new Transportr(server.url);
			const searchParams = { type: 'application/x-characterization garbage', body: 'x' };
			const parseSpy = vi.spyOn(MediaType, 'parse');

			await expect(transportr.get('/typed', { searchParams })).resolves.toBeUndefined();
			await expect(transportr.get('/typed', { searchParams })).resolves.toBeUndefined();

			expect(parseSpy.mock.calls.filter(([ value ]) => value === searchParams.type)).toHaveLength(1);
		});
	});
});
