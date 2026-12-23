import { afterAll, afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { HttpError } from '../src/http-error.js';
import { ResponsePromise } from '../src/response-promise.js';
import { startTestServer, type TestServer } from './scripts/server.js';
import type { Json, ResponseHandler } from '../src/index.js';

type User = { id: string; firstName: string; lastName: string };

const user: User = { id: '1', firstName: 'Miles', lastName: 'Davis' };
const defaultAccept = 'application/json;charset=utf-8';

/**
 * Waits for queued microtasks and one macrotask so deferred request work has started.
 * @returns A promise resolved after the next macrotask.
 */
const nextMacrotask = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0) });

describe('ResponsePromise', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });

	afterEach(() => {
		server.reset();
		vi.restoreAllMocks();
	});

	describe('automatic decoding', () => {
		it('returns a chainable ResponsePromise rather than a native promise', () => {
			const api = new Transportr(server.url);
			const pending = api.get('/json');

			expect(pending).toBeInstanceOf(ResponsePromise);
			expect(pending).not.toBeInstanceOf(Promise);
			expect(Object.prototype.toString.call(pending)).toBe('[object ResponsePromise]');
			expectTypeOf(pending).toEqualTypeOf<ResponsePromise>();

			return pending;
		});

		it('resolves to the body decoded from the response Content-Type, typed unknown', async () => {
			const api = new Transportr(server.url);

			const json = await api.get('/json');
			const text = await api.get('/text');
			const empty = await api.get('/empty-json');

			expectTypeOf(json).toBeUnknown();
			expect(json).toEqual(user);
			expect(text).toBe('hello');
			expect(empty).toBeUndefined();
			expect(server.requests.map(({ headers }) => headers.accept)).toEqual([ defaultAccept, defaultAccept, defaultAccept ]);
		});

		it('supports catch and finally like a native promise', async () => {
			const api = new Transportr(server.url);
			const onFinally = vi.fn();

			const error = await api.get('/status/500').finally(onFinally).catch((cause: unknown) => cause);

			expect(error).toBeInstanceOf(HttpError);
			expect((error as HttpError).statusCode).toBe(500);
			expect(onFinally).toHaveBeenCalledTimes(1);
		});
	});

	describe('single request and single decode', () => {
		it('sends exactly one request and observes the same result on repeated awaits', async () => {
			const api = new Transportr(server.url);
			const pending = api.get('/json');

			const first = await pending;
			const second = await pending;
			const third = await pending.then((value) => value);

			expect(first).toEqual(user);
			expect(second).toBe(first);
			expect(third).toBe(first);
			expect(server.requests).toHaveLength(1);
		});

		it('runs a selected parser once and shares its result across observers', async () => {
			const api = new Transportr(server.url);
			const parser = vi.fn<ResponseHandler<string>>(async (response) => (await response.text()).toUpperCase());
			const pending = api.get('/text');
			const parsed = pending.as(parser);

			const [ a, b, c ] = await Promise.all([ parsed, parsed, pending ]);

			expect(a).toBe('HELLO');
			expect(b).toBe(a);
			expect(c).toBe(a);
			expect(parser).toHaveBeenCalledTimes(1);
			expect(server.requests).toHaveLength(1);
		});

		it('gives deduplicated consumers independent bodies for their selected decoders', async () => {
			const api = new Transportr(server.url, { dedupe: true, credentials: 'omit' });
			const textWithJsonAccept: ResponseHandler<string> = Object.assign(async (response: Response) => response.text(), { accept: 'application/json' });

			const [ first, second, raw ] = await Promise.all([
				api.get('/json').json<User>(),
				api.getJson<User>('/json'),
				api.get('/json').as(textWithJsonAccept)
			]);

			expect(first).toEqual(user);
			expect(second).toEqual(user);
			expect(second).not.toBe(first);
			expect(JSON.parse(raw)).toEqual(user);
			expect(server.requests).toHaveLength(1);
		});
	});

	describe('decoder selection', () => {
		it('sets Accept from the selected decoder before beforeRequest hooks run', async () => {
			const api = new Transportr(server.url);
			const seenAccept: (string | null)[] = [];
			const beforeRequest = vi.fn((options: { headers?: unknown }) => { seenAccept.push(new Headers(options.headers as HeadersInit).get('accept')) });

			const data = await api.get('/echo', { hooks: { beforeRequest: [ beforeRequest ] } }).json<{ headers: Record<string, string> }>();

			expect(seenAccept).toEqual([ 'application/json' ]);
			expect(data?.headers.accept).toBe('application/json');
		});

		it('uses the same Accept precedence as the named conveniences', async () => {
			const api = new Transportr(server.url, { headers: { accept: 'application/xml' } });

			await api.get('/text', { headers: { accept: 'text/csv' } }).text();
			await api.getText('/text', { headers: { accept: 'text/csv' } });
			await api.get('/json', { headers: { accept: 'text/csv' } }).json();
			await api.getJson('/json', { headers: { accept: 'text/csv' } });
			await api.get('/binary').blob();
			await api.get('/binary').arrayBuffer();
			await api.get('/binary').stream().then((stream) => stream?.cancel());

			expect(server.requests.map(({ headers }) => headers.accept)).toEqual([
				'text/plain',
				'text/plain',
				'application/json',
				'application/json',
				'application/octet-stream',
				'application/octet-stream',
				'application/octet-stream'
			]);
		});

		it('lets beforeRequest hooks override the decoder Accept header', async () => {
			const api = new Transportr(server.url);

			await api.get('/text', { hooks: { beforeRequest: [ (options) => { (options.headers as Headers).set('accept', 'text/x-custom') } ] } }).text();

			expect(server.requests[0]?.headers.accept).toBe('text/x-custom');
		});

		it('sends a custom parser accept metadata and keeps the default Accept when it has none', async () => {
			const api = new Transportr(server.url);
			const csv: ResponseHandler<string[]> = Object.assign(async (response: Response) => (await response.text()).split(','), { accept: 'text/csv' });
			const plain = async (response: Response): Promise<number> => (await response.text()).length;

			const rows = await api.get('/text').as(csv);
			const length = await api.get('/text').as(plain);

			expectTypeOf(rows).toEqualTypeOf<string[]>();
			expectTypeOf(length).toEqualTypeOf<number>();
			expect(rows).toEqual([ 'hello' ]);
			expect(length).toBe(5);
			expect(server.requests.map(({ headers }) => headers.accept)).toEqual([ 'text/csv', defaultAccept ]);
		});

		it('applies decoders to body methods', async () => {
			const api = new Transportr(server.url);

			const echoed = await api.post('/echo', { name: 'Miles' }).json<{ method: string; body: string; headers: Record<string, string> }>();

			expect(echoed?.method).toBe('POST');
			expect(JSON.parse(echoed!.body)).toEqual({ name: 'Miles' });
			expect(echoed?.headers.accept).toBe('application/json');
		});

		it('throws a TypeError when a second decoder is selected', async () => {
			const api = new Transportr(server.url);
			const pending = api.get('/json');
			const json = pending.json<User>();

			expect(() => pending.text()).toThrow(new TypeError('A response decoder has already been selected for this request'));
			expect(() => pending.json()).toThrow(TypeError);
			await expect(json).resolves.toEqual(user);
			expect(server.requests).toHaveLength(1);
		});

		it('throws a TypeError when a decoder is selected after the request started', async () => {
			const api = new Transportr(server.url);
			const pending = api.get('/json');

			await Promise.resolve();

			expect(() => pending.json()).toThrow(new TypeError('A response decoder must be selected synchronously, before the request starts or its result is observed'));
			await expect(pending).resolves.toEqual(user);
			expect(server.requests[0]?.headers.accept).toBe(defaultAccept);
		});

		it('throws a TypeError when a decoder is selected after the result was observed', async () => {
			const api = new Transportr(server.url);
			const pending = api.get('/text');
			const observed = pending.then((value) => value);

			expect(() => pending.json()).toThrow(TypeError);
			await expect(observed).resolves.toBe('hello');
		});

		it('rejects a non-function parser', () => {
			const api = new Transportr(server.url);
			const pending = api.get('/text');

			expect(() => pending.as('json' as unknown as ResponseHandler)).toThrow(TypeError);

			return pending;
		});
	});

	describe('explicit JSON decoding', () => {
		it('parses JSON regardless of a misleading Content-Type', async () => {
			const api = new Transportr(server.url);

			const automatic = await api.get('/mislabeled-json');
			const explicit = await api.get('/mislabeled-json').json<{ ok: boolean }>();
			const convenience = await api.getJson<{ ok: boolean }>('/mislabeled-json');

			expect(automatic).toBe('{"ok":true}');
			expect(explicit).toEqual({ ok: true });
			expect(convenience).toEqual({ ok: true });
			expectTypeOf(explicit).toEqualTypeOf<{ ok: boolean } | undefined>();
			const defaultJson = api.get('/json').json();
			expectTypeOf(defaultJson).toEqualTypeOf<Promise<Json | undefined>>();
			await defaultJson;
		});

		it('rejects malformed JSON through the error lifecycle without a content-type fallback', async () => {
			const api = new Transportr(server.url);
			const events: string[] = [];
			const registrations = [ Transportr.RequestEvent.SUCCESS, Transportr.RequestEvent.ERROR, Transportr.RequestEvent.COMPLETE ]
				.map((name) => api.register(name, () => { events.push(name) }));

			try {
				const error = await api.get('/text').json().catch((cause: unknown) => cause);

				expect(error).toBeInstanceOf(HttpError);
				expect((error as HttpError).cause).toBeInstanceOf(SyntaxError);
				expect(events).toEqual([ 'error', 'complete' ]);
			} finally {
				for (const registration of registrations) { api.unregister(registration) }
			}
		});

		it('resolves an empty JSON body to undefined', async () => {
			const api = new Transportr(server.url);

			await expect(api.get('/empty-json').json()).resolves.toBeUndefined();
			await expect(api.getJson('/empty-json')).resolves.toBeUndefined();
		});
	});

	describe('scheduling', () => {
		it('sends fire-and-forget requests that are never awaited', async () => {
			const api = new Transportr(server.url);
			const complete = vi.fn();
			const registration = api.register(Transportr.RequestEvent.COMPLETE, complete);

			try {
				api.post('/echo', { fire: 'and forget' });
				api.get('/json').json();

				await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(2));
				expect(server.requests.map(({ method }) => method).sort()).toEqual([ 'GET', 'POST' ]);
			} finally {
				api.unregister(registration);
			}
		});

		it('defers request execution to the next microtask', async () => {
			const api = new Transportr(server.url);
			const configured = vi.fn();
			const registration = api.register(Transportr.RequestEvent.CONFIGURED, configured);

			try {
				const pending = api.get('/json');

				expect(configured).not.toHaveBeenCalled();

				await nextMacrotask();

				expect(configured).toHaveBeenCalledTimes(1);
				await pending;
			} finally {
				api.unregister(registration);
			}
		});

		it('works with Transportr.all and Transportr.race', async () => {
			const api = new Transportr(server.url);

			const [ json, text, raw ] = await Transportr.all([ api.get('/json').json<User>(), api.getText('/text'), api.get('/binary') ]);
			const winner = await Transportr.race([ (signal) => api.get('/json', { signal }), (signal) => api.get('/delay/500', { signal }) ]);

			expectTypeOf(json).toEqualTypeOf<User | undefined>();
			expectTypeOf(text).toEqualTypeOf<string>();
			expectTypeOf(raw).toBeUnknown();
			expect(json).toEqual(user);
			expect(text).toBe('hello');
			expect(raw).toBeInstanceOf(ReadableStream);
			await (raw as ReadableStream).cancel();
			expect(winner).toEqual(user);
		});
	});

	describe('path validation', () => {
		it.each([
			[ 'an options object', { headers: { accept: 'text/plain' } } ],
			[ 'null', null ],
			[ 'a number', 42 ]
		])('rejects %s passed as the path without sending a request', async (_label, path) => {
			const api = new Transportr(server.url);
			const configured = vi.fn();
			const registration = api.register(Transportr.RequestEvent.CONFIGURED, configured);
			const invalidPath = path as unknown as string;

			try {
				await expect(api.get(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.get(invalidPath).json()).rejects.toThrow(TypeError);
				await expect(api.post(invalidPath, { a: 1 })).rejects.toThrow(TypeError);
				await expect(api.put(invalidPath, { a: 1 })).rejects.toThrow(TypeError);
				await expect(api.patch(invalidPath, { a: 1 })).rejects.toThrow(TypeError);
				await expect(api.delete(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.getText(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.head(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.options(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.request(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.getEventStream(invalidPath)).rejects.toThrow(TypeError);
				await expect(api.getJsonStream(invalidPath)).rejects.toThrow(TypeError);

				expect(configured).not.toHaveBeenCalled();
				expect(server.requests).toHaveLength(0);
			} finally {
				api.unregister(registration);
			}
		});

		it('accepts an undefined path with options', async () => {
			const api = new Transportr(`${server.url}/echo`);

			await expect(api.get(undefined, { headers: { 'x-test': '1' } })).resolves.toMatchObject({
				pathname: '/echo',
				method: 'GET',
				headers: { 'x-test': '1' }
			});
		});
	});
});
