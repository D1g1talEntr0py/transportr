import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { ndjson, sse } from '../src/stream.js';
import { startTestServer, type TestServer } from './scripts/server.js';

const eventStream = { type: 'text/event-stream', body: 'event: greet\ndata: hello\n\ndata: world\n\n' };
const jsonLines = { type: 'application/x-ndjson', body: '{"id":1}\n{"id":2}\n' };

/**
 * Collects every item from an async iterable.
 * @param iterable The iterable to drain.
 * @returns The collected items.
 */
const collect = async <T>(iterable: AsyncIterable<T>): Promise<T[]> => {
	const items: T[] = [];
	for await (const item of iterable) { items.push(item) }

	return items;
};

/**
 * Imports a fresh copy of the core so module mocks apply to its lazy stream import.
 * @returns The freshly imported Transportr class.
 */
const importFreshTransportr = async (): Promise<typeof Transportr> => (await import('../src/transportr.js')).Transportr;

describe('/stream entry', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });

	afterEach(() => {
		server.reset();
		vi.doUnmock('../src/stream.js');
		vi.restoreAllMocks();
	});

	describe('explicit parsers', () => {
		it('parse Server-Sent Events with .as(sse())', async () => {
			const events = await collect(await new Transportr(server.url).get('/typed', { searchParams: eventStream }).as(sse()));

			expect(events).toMatchObject([ { event: 'greet', data: 'hello' }, { data: 'world' } ]);
			expect(server.requests.at(-1)?.headers.accept).toBe('text/event-stream');
		});

		it('parse NDJSON records with .as(ndjson())', async () => {
			const records = await collect(await new Transportr(server.url).get('/typed', { searchParams: jsonLines }).as(ndjson<{ id: number }>()));

			expect(records).toEqual([ { id: 1 }, { id: 2 } ]);
			expect(server.requests.at(-1)?.headers.accept).toBe('application/x-ndjson');
		});

		it('enforce the record size limit', async () => {
			const records = await new Transportr(server.url).get('/typed', { searchParams: jsonLines }).as(ndjson({ maxRecordBytes: 4 }));

			await expect(collect(records)).rejects.toThrow('Stream record size exceeds maximum limit of 4 bytes');
		});

		it.each([ -1, 1.5, Number.POSITIVE_INFINITY ])('reject an invalid record size limit of %s', (maxRecordBytes) => {
			expect(() => sse({ maxRecordBytes })).toThrow(RangeError);
			expect(() => ndjson({ maxRecordBytes })).toThrow(RangeError);
		});
	});

	describe('root stream conveniences', () => {
		it('parse event streams and NDJSON through the lazily loaded parsers', async () => {
			const api = new Transportr(server.url);

			await expect(collect(await api.getEventStream('/typed', { searchParams: eventStream }))).resolves.toMatchObject([ { event: 'greet', data: 'hello' }, { data: 'world' } ]);
			await expect(collect(await api.getJsonStream('/typed', { searchParams: jsonLines }))).resolves.toEqual([ { id: 1 }, { id: 2 } ]);
		});

		it('apply the per-request record size limit', async () => {
			const records = await new Transportr(server.url).getJsonStream('/typed', { searchParams: jsonLines, maxStreamRecordBytes: 4 });

			await expect(collect(records)).rejects.toThrow('Stream record size exceeds maximum limit of 4 bytes');
		});
	});

	describe('with a mocked stream module', () => {
		beforeEach(() => { vi.resetModules() });

		it('does not load the stream module for decoded requests', async () => {
			let loads = 0;
			vi.doMock('../src/stream.js', async (importOriginal) => {
				loads++;

				return importOriginal();
			});
			const api = new (await importFreshTransportr())(server.url);

			await api.get('/json');
			await api.get('/stream').text();
			expect(loads).toBe(0);

			await collect(await api.getJsonStream('/typed', { searchParams: jsonLines }));
			expect(loads).toBe(1);
		});

		it('rejects once without reporting success when the stream module fails to load', async () => {
			vi.doMock('../src/stream.js', () => { throw new Error('chunk load failed') });
			const api = new (await importFreshTransportr())(server.url);
			const success = vi.fn();
			const complete = vi.fn();
			api.register('success', success);
			api.register('complete', complete);

			await expect(api.getEventStream('/typed', { searchParams: eventStream })).rejects.toMatchObject({ name: 'HttpError', statusCode: 500 });

			expect(success).not.toHaveBeenCalled();
			expect(complete).toHaveBeenCalledTimes(1);
		});

		it('rejects an abort during the stream module load without parsing', async () => {
			let release!: () => void;
			const gate = new Promise<void>((resolve) => { release = resolve });
			let markResponded!: () => void;
			const responded = new Promise<void>((resolve) => { markResponded = resolve });
			const parse = vi.fn();
			vi.doMock('../src/stream.js', async (importOriginal) => {
				await gate;

				return { ...await importOriginal<typeof import('../src/stream.js')>(), ndjson: parse };
			});
			const api = new (await importFreshTransportr())(server.url);
			const success = vi.fn();
			api.register('success', success);
			const controller = new AbortController();

			const request = api.getJsonStream('/typed', { searchParams: jsonLines, signal: controller.signal, hooks: { afterResponse: [ () => { markResponded() } ] } });
			await responded;
			await new Promise((resolve) => setTimeout(resolve, 0));
			controller.abort();

			await expect(request).rejects.toMatchObject({ name: 'HttpError', statusCode: 499 });

			release();
			await new Promise((resolve) => setTimeout(resolve, 10));

			expect(parse).not.toHaveBeenCalled();
			expect(success).not.toHaveBeenCalled();
		});
	});
});
