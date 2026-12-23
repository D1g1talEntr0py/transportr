import { describe, it, expect, expectTypeOf, vi, beforeEach, afterEach } from 'vitest';
import { isHttpError, safe, Transportr } from '../src/transportr.js';
import { DomTransportr } from '../src/dom.js';
import { HttpError } from '../src/http-error.js';
import type { DisposableResponse, Json, RequestEventDataMap, RequestOptions, Result } from '../src/index.js';

type User = { id: number; name: string };

const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const streamOf = (text: string): ReadableStream<Uint8Array> => new ReadableStream({
	start(controller) {
		controller.enqueue(new TextEncoder().encode(text));
		controller.close();
	}
});

describe('safe()', () => {
	const mockFetch = vi.fn();

	beforeEach(() => {
		global.fetch = mockFetch;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		mockFetch.mockReset();
		Transportr.unregisterAll();
	});

	it('infers Result types from requests and decoders', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockImplementation(() => Promise.resolve(jsonResponse({ id: 1, name: 'Alice' })));

		const automatic = safe(transportr.get('/test'));
		const json = safe(transportr.getJson('/test'));
		const asserted = safe(transportr.get('/test').json<User>());
		const raw = safe(transportr.request('/test'));

		expectTypeOf(automatic).toEqualTypeOf<Promise<Result<unknown, Error>>>();
		expectTypeOf(json).toEqualTypeOf<Promise<Result<Json | undefined, Error>>>();
		expectTypeOf(asserted).toEqualTypeOf<Promise<Result<User | undefined, Error>>>();
		expectTypeOf(raw).toEqualTypeOf<Promise<Result<DisposableResponse<unknown>, Error>>>();
		expectTypeOf<RequestOptions>().not.toHaveProperty('unwrap');
		expectTypeOf<NonNullable<ConstructorParameters<typeof Transportr>[1]>>().not.toHaveProperty('unwrap');
		expectTypeOf<{ method: 'POST'; body: string }>().toExtend<RequestOptions>();
		expectTypeOf<{ method: 'GET'; body: string }>().not.toExtend<RequestOptions>();
		expectTypeOf<RequestEventDataMap['configured']['headers']>().toEqualTypeOf<Headers>();

		const [ ok, user ] = await asserted;
		if (ok) {
			expectTypeOf(user).toEqualTypeOf<User | undefined>();
		} else {
			expectTypeOf(user).toEqualTypeOf<Error>();
		}

		expect(await automatic).toEqual([ true, { id: 1, name: 'Alice' } ]);
		expect(await json).toEqual([ true, { id: 1, name: 'Alice' } ]);
		expect([ ok, user ]).toEqual([ true, { id: 1, name: 'Alice' } ]);
		const [ rawOk, response ] = await raw;
		expect(rawOk).toBe(true);
		if (rawOk) { response.dispose() }
	});

	it('should return [true, data] on success', async () => {
		const transportr = new Transportr('https://api.example.com');
		const responseBody = { id: 1, name: 'Alice' };
		mockFetch.mockResolvedValueOnce(jsonResponse(responseBody));

		const [ ok, result ] = await safe(transportr.getJson('/users/1'));

		expect(ok).toBe(true);
		expect(result).toEqual(responseBody);
	});

	it('should return [false, HttpError] on HTTP error, preserving the error identity', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Not Found', {
			status: 404,
			statusText: 'Not Found'
		}));
		const errors: unknown[] = [];
		transportr.register(Transportr.RequestEvent.ERROR, (_event, error) => { errors.push(error) });

		const [ ok, result ] = await safe(transportr.getJson('/users/999'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
		expect(isHttpError(result)).toBe(true);
		expect(result).toBe(errors[0]);
		if (isHttpError(result)) { expect(result.statusCode).toBe(404) }
	});

	it('should return a single contextual failure when beforeError throws', async () => {
		const transportr = new Transportr('https://api.example.com');
		const beforeError = vi.fn(() => { throw new Error('hook failed') });
		mockFetch.mockResolvedValueOnce(new Response('Bad Request', {
			status: 400,
			statusText: 'Bad Request'
		}));

		const [ ok, result ] = await safe(transportr.get('/bad-request', {
			retry: 2,
			hooks: { beforeError: [ beforeError ] }
		}));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
		expect(isHttpError(result)).toBe(true);
		if (isHttpError(result)) {
			expect(result.statusCode).toBe(400);
			expect(result.cause).toBeInstanceOf(Error);
		}
		expect(beforeError).toHaveBeenCalledTimes(1);
		expect(mockFetch).toHaveBeenCalledTimes(1);
	});

	it('should return [false, error] on network error', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockRejectedValueOnce(new TypeError('Network error'));

		const [ ok, result ] = await safe(transportr.get('/unreachable'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(Error);
	});

	it('should work with body methods and decoders', async () => {
		const transportr = new Transportr('https://api.example.com');
		const responseBody = { id: 2, name: 'Bob' };
		mockFetch.mockResolvedValueOnce(jsonResponse(responseBody, 201));

		const [ ok, result ] = await safe(transportr.post('/users', { name: 'Bob' }).json<User>());

		expect(ok).toBe(true);
		expect(result).toEqual(responseBody);
	});

	it('should work with options and no path', async () => {
		const transportr = new Transportr('https://api.example.com/status');
		mockFetch.mockResolvedValueOnce(jsonResponse({ status: 'ok' }));

		const [ ok, result ] = await safe(transportr.getJson(undefined, { headers: { 'x-test': '1' } }));

		expect(ok).toBe(true);
		expect(result).toEqual({ status: 'ok' });
	});

	it('should return a TypeError when options are passed in place of the path', async () => {
		const transportr = new Transportr('https://api.example.com');

		const [ ok, result ] = await safe(transportr.getJson({ timeout: 1000 } as unknown as string));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(TypeError);
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('should not change the outcome of the wrapped request', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));

		const request = transportr.getJson('/test');
		const [ ok, data ] = await safe(request);

		expect(ok).toBe(true);
		expect(data).toEqual({ ok: true });
		await expect(request).resolves.toEqual({ ok: true });
		expect(mockFetch).toHaveBeenCalledOnce();
	});

	it('should normalize non-Error rejections to Error', async () => {
		const [ stringOk, stringError ] = await safe(Promise.reject('boom' as unknown as Error));
		const rejectingThenable = { then: (_resolve: unknown, reject: (reason: unknown) => void) => { reject(42) } } as unknown as PromiseLike<number>;
		const [ thenableOk, thenableError ] = await safe(rejectingThenable);
		const original = new RangeError('kept');
		const [ errorOk, error ] = await safe(Promise.reject(original));

		expect(stringOk).toBe(false);
		expect(stringError).toEqual(new Error('boom'));
		expect(thenableOk).toBe(false);
		expect(thenableError).toEqual(new Error('42'));
		expect(errorOk).toBe(false);
		expect(error).toBe(original);
	});

	it('should resolve any PromiseLike value', async () => {
		const thenable = { then: (resolve: (value: string) => void) => { resolve('value') } } as unknown as PromiseLike<string>;

		expect(await safe(thenable)).toEqual([ true, 'value' ]);
	});

	it('should return configuration errors as ordinary errors', async () => {
		const transportr = new Transportr('https://api.example.com');

		const [ ok, error ] = await safe(transportr.get('/test', { timeout: -1 }));

		expect(ok).toBe(false);
		expect(error).toBeInstanceOf(RangeError);
		expect(isHttpError(error)).toBe(false);
	});

	it('should return byte-limit configuration errors without invoking the transport', async () => {
		const transportr = new Transportr('https://api.example.com');

		const [ bodyOk, bodyError ] = await safe(transportr.get('/test', { maxErrorBodyBytes: -1 }));
		const [ streamOk, streamError ] = await safe(transportr.getJsonStream('/test', { maxStreamRecordBytes: -1 }));

		expect(bodyOk).toBe(false);
		expect(bodyError).toBeInstanceOf(RangeError);
		expect(streamOk).toBe(false);
		expect(streamError).toBeInstanceOf(RangeError);
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('should work with multiple sequential calls', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(jsonResponse({ ok: true }));
		mockFetch.mockResolvedValueOnce(new Response('Error', {
			status: 500,
			statusText: 'Internal Server Error'
		}));

		const [ ok1, result1 ] = await safe(transportr.getJson('/ok'));
		const [ ok2, result2 ] = await safe(transportr.getJson('/fail'));

		expect(ok1).toBe(true);
		expect(result1).toEqual({ ok: true });
		expect(ok2).toBe(false);
		expect(result2).toBeInstanceOf(HttpError);
	});

	it('should work with options() method on success', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response(null, {
			status: 200,
			headers: { allow: 'GET, POST, PUT' }
		}));

		const [ ok, result ] = await safe(transportr.options('/resource'));

		expect(ok).toBe(true);
		expect(result).toEqual([ 'GET', 'POST', 'PUT' ]);
	});

	it('should work with options() method on error', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Forbidden', {
			status: 403,
			statusText: 'Forbidden'
		}));

		const [ ok, result ] = await safe(transportr.options('/resource'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
	});

	it('should work with request() method on success', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('OK', {
			status: 200,
			headers: { 'content-type': 'text/plain' }
		}));

		const [ ok, result ] = await safe(transportr.request('/resource'));

		expect(ok).toBe(true);
		expect(result).toBeInstanceOf(Response);
		if (ok) { result.dispose() }
	});

	it('should release a raw response exactly once when disposed repeatedly', async () => {
		const transportr = new Transportr('https://api.example.com');
		const cancel = vi.fn();
		const response = new Response(new ReadableStream({ cancel }), { status: 200 });
		mockFetch.mockResolvedValueOnce(response);

		const [ ok, result ] = await safe(transportr.request('/resource'));
		if (!ok) { throw new Error('Expected a successful Result response') }

		result.dispose();
		result.dispose();
		await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
		Transportr.abortAll();
		expect(cancel).toHaveBeenCalledOnce();
	});

	it('should work with request() method on error', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Not Found', {
			status: 404,
			statusText: 'Not Found'
		}));

		const [ ok, result ] = await safe(transportr.request('/missing'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
	});

	it('should work with getEventStream() on success', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response(streamOf('data: hello\n\n'), {
			status: 200,
			headers: { 'content-type': 'text/event-stream' }
		}));

		const [ ok, result ] = await safe(transportr.getEventStream('/events'));

		expect(ok).toBe(true);
		const events = [];
		for await (const event of result as AsyncIterable<unknown>) {
			events.push(event);
		}
		expect(events).toHaveLength(1);
	});

	it('should work with getEventStream() on error', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Unauthorized', {
			status: 401,
			statusText: 'Unauthorized'
		}));

		const [ ok, result ] = await safe(transportr.getEventStream('/events'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
	});

	it('should work with getJsonStream() on success', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response(streamOf('{"id":1}\n'), {
			status: 200,
			headers: { 'content-type': 'application/x-ndjson' }
		}));

		const [ ok, result ] = await safe(transportr.getJsonStream('/export'));

		expect(ok).toBe(true);
		const records = [];
		for await (const record of result as AsyncIterable<unknown>) {
			records.push(record);
		}
		expect(records).toEqual([ { id: 1 } ]);
	});

	it('should not capture errors raised later while iterating a stream', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response(streamOf('{"id":1}\nnot json\n'), {
			status: 200,
			headers: { 'content-type': 'application/x-ndjson' }
		}));

		const [ ok, result ] = await safe(transportr.getJsonStream('/export'));
		if (!ok) { throw new Error('Expected the stream request to succeed') }

		const records: unknown[] = [];
		await expect((async () => { for await (const record of result) { records.push(record) } })()).rejects.toThrow(SyntaxError);
		expect(records).toEqual([ { id: 1 } ]);
	});

	it('should work with getJsonStream() on error', async () => {
		const transportr = new Transportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Server Error', {
			status: 500,
			statusText: 'Internal Server Error'
		}));

		const [ ok, result ] = await safe(transportr.getJsonStream('/export'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
	});

	it('should return HttpError from getHtml with a selector', async () => {
		const transportr = new DomTransportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Not Found', {
			status: 404,
			statusText: 'Not Found'
		}));

		const [ ok, result ] = await safe(transportr.getHtml('/page', {}, '#test'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
	});

	it('should return HttpError from getHtmlFragment with a selector', async () => {
		const transportr = new DomTransportr('https://api.example.com');
		mockFetch.mockResolvedValueOnce(new Response('Forbidden', {
			status: 403,
			statusText: 'Forbidden'
		}));

		const [ ok, result ] = await safe(transportr.getHtmlFragment('/fragment', {}, '.item'));

		expect(ok).toBe(false);
		expect(result).toBeInstanceOf(HttpError);
	});
});
