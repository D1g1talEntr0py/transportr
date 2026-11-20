import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { HttpError } from '../src/http-error.js';
import type { ServerSentEvent } from '../src/@types/index.js';

/**
 * Creates a ReadableStream from string or byte chunks, simulating a streaming response.
 * @param chunks The string chunks to stream.
 * @returns A ReadableStream of Uint8Array.
 */
const createStream = (chunks: Array<string | Uint8Array>): ReadableStream<Uint8Array> => {
	const encoder = new TextEncoder();
	let index = 0;
	return new ReadableStream({
		pull(controller) {
			if (index < chunks.length) {
				const chunk = chunks[index]!;
				controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
				index++;
			} else {
				controller.close();
			}
		}
	});
};

const createTrackedStream = (chunks: Array<string | Uint8Array>, closeAfterChunks = true): { stream: ReadableStream<Uint8Array>; cancel: ReturnType<typeof vi.fn> } => {
	const encoder = new TextEncoder();
	let index = 0;
	const cancel = vi.fn();
	const stream = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (index < chunks.length) {
				const chunk = chunks[index]!;
				controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
				index++;
			} else if (closeAfterChunks) {
				controller.close();
			}
		},
		cancel
	});

	return { stream, cancel };
};

/**
 * Creates a mock Response with a streaming body.
 * @param chunks The response chunks.
 * @param headers Optional headers.
 * @returns A Response object.
 */
const createStreamingResponse = (chunks: Array<string | Uint8Array>, headers: Record<string, string> = {}): Response => {
	return new Response(createStream(chunks), {
		status: 200,
		statusText: 'OK',
		headers: new Headers({ 'content-type': 'text/event-stream', ...headers })
	});
};

describe('Streaming Features', () => {
	const mockFetch = vi.fn();

	beforeEach(() => {
		global.fetch = mockFetch;
	});

	afterEach(() => {
		vi.restoreAllMocks();
		Transportr.unregisterAll();
	});

	describe('getEventStream (SSE)', () => {
		it('should keep ownership until an abandoned stream is cancelled', async () => {
			let bodyCancelled = false;
			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(new ReadableStream({
				cancel() { bodyCancelled = true }
			}), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
			const transportr = new Transportr('https://api.example.com');
			const complete = vi.fn();
			const registration = Transportr.register(Transportr.RequestEvent.COMPLETE, complete);

			try {
				await transportr.getEventStream('/stream');
				expect(complete).not.toHaveBeenCalled();
				Transportr.abortAll();
				await vi.waitFor(() => expect(bodyCancelled).toBe(true));
				expect(complete).not.toHaveBeenCalled();
			} finally {
				Transportr.unregister(registration);
			}
		});

		it('should release a never-iterated stream when explicitly disposed', async () => {
			let bodyCancelled = false;
			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(new ReadableStream({ cancel() { bodyCancelled = true } }), { status: 200, headers: { 'content-type': 'text/event-stream' } }));
			const transportr = new Transportr('https://api.example.com');
			const stream = await transportr.getEventStream('/stream');
			const allComplete = vi.fn();
			transportr.register(Transportr.RequestEvent.ALL_COMPLETE, allComplete);

			stream.dispose();
			stream.dispose();
			await vi.waitFor(() => expect(bodyCancelled).toBe(true));

			// The disposed operation must no longer count as in flight.
			vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } }));
			await transportr.get('/next');
			expect(allComplete).toHaveBeenCalledOnce();
		});


		it('should parse a single SSE event', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'event: message\ndata: hello world\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]).toEqual({
				event: 'message',
				data: 'hello world',
				id: '',
				retry: undefined
			});
		});

		it('should parse multiple SSE events from a single chunk', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: first\n\ndata: second\n\nevent: custom\ndata: third\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(3);
			expect(events[0]!.data).toBe('first');
			expect(events[1]!.data).toBe('second');
			expect(events[2]!.event).toBe('custom');
			expect(events[2]!.data).toBe('third');
		});

		it('should handle events split across multiple chunks', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: hel',
				'lo world\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('hello world');
		});

		it('should parse id and retry fields', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'id: 42\nretry: 5000\ndata: payload\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.id).toBe('42');
			expect(events[0]!.retry).toBe(5000);
			expect(events[0]!.data).toBe('payload');
		});

		it('should handle multi-line data fields', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: line1\ndata: line2\ndata: line3\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('line1\nline2\nline3');
		});

		it('should skip comment lines', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				': this is a comment\ndata: actual data\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('actual data');
		});

		it('should handle custom event types', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'event: ping\n\nevent: update\ndata: new value\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.event).toBe('update');
			expect(events[0]!.data).toBe('new value');
		});

		it('should strip single leading space from field values', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: has space\n\ndata:no space\n\ndata:  two spaces\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/stream')) {
				events.push(event);
			}

			expect(events).toHaveLength(3);
			expect(events[0]!.data).toBe('has space');
			expect(events[1]!.data).toBe('no space');
			expect(events[2]!.data).toBe(' two spaces'); // only first space stripped
		});

		it('should use POST method when body is provided in options', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: response\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/chat', { body: { prompt: 'hello' } })) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			const lastCall = mockFetch.mock.calls[mockFetch.mock.calls.length - 1]!;
			expect(lastCall[1]).toHaveProperty('method', 'POST');
		});
	});

	describe('getJsonStream (NDJSON)', () => {
		it('should parse single NDJSON line', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1,"name":"Alice"}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export')) {
				records.push(record);
			}

			expect(records).toHaveLength(1);
			expect(records[0]).toEqual({ id: 1, name: 'Alice' });
		});

		it('should parse multiple NDJSON lines', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1}\n{"id":2}\n{"id":3}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export')) {
				records.push(record);
			}

			expect(records).toHaveLength(3);
			expect(records[0]).toEqual({ id: 1 });
			expect(records[1]).toEqual({ id: 2 });
			expect(records[2]).toEqual({ id: 3 });
		});

		it('should handle lines split across chunks', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":', '1}\n{"id":2}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export')) {
				records.push(record);
			}

			expect(records).toHaveLength(2);
			expect(records[0]).toEqual({ id: 1 });
			expect(records[1]).toEqual({ id: 2 });
		});

		it('should handle remaining buffer after stream ends', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1}']), // no trailing newline
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export')) {
				records.push(record);
			}

			expect(records).toHaveLength(1);
			expect(records[0]).toEqual({ id: 1 });
		});

		it('should trim the complete final line when flushing the buffer', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['  {"id":1}  ']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export')) {
				records.push(record);
			}

			expect(records).toEqual([{ id: 1 }]);
		});

		it('should skip empty lines', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1}\n\n\n{"id":2}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export')) {
				records.push(record);
			}

			expect(records).toHaveLength(2);
		});

		it('should support generic typing', async () => {
			interface User { id: number; name: string }

			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1,"name":"Alice"}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: User[] = [];
			for await (const record of await transportr.getJsonStream<User>('/export')) {
				records.push(record);
			}

			expect(records).toHaveLength(1);
			expect(records[0]!.name).toBe('Alice');
		});
	});

	describe('SSE record limits (INC-04)', () => {
		it('should use a custom record limit and reject non-empty records at zero', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: hello\n\n']));
			const stream = await transportr.getEventStream('/events', { maxStreamRecordBytes: 10 });
			await expect(async () => {
				for await (const _item of stream) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit of 10 bytes/);

			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: x\n\n']));
			const zeroStream = await transportr.getEventStream('/events', { maxStreamRecordBytes: 0 });
			await expect(async () => {
				for await (const _item of zeroStream) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit of 0 bytes/);
		});

		it('should reject invalid stream record limits', async () => {
			const transportr = new Transportr('https://api.example.com');
			for (const value of [ -1, 1.5, Number.POSITIVE_INFINITY, Number.NaN, Number.MAX_SAFE_INTEGER + 1 ]) {
				await expect(transportr.getEventStream('/events', { maxStreamRecordBytes: value })).rejects.toThrow(/maxStreamRecordBytes must be a finite non-negative safe integer/);
			}
		});

		it('should bound a terminated event by total encoded bytes, not leftover input', async () => {
			const transportr = new Transportr('https://api.example.com');
			const data = 'x'.repeat(1024 * 1024);
			mockFetch.mockResolvedValueOnce(createStreamingResponse([`data: ${data}\n\n`]));

			const stream = await transportr.getEventStream('/events');
			await expect(async () => {
				for await (const _item of stream) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit/);
		});

		it('should bound an event assembled from many short lines and comments', async () => {
			const transportr = new Transportr('https://api.example.com');
			const lines = Array.from({ length: 150000 }, () => 'data:x').join('\n');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([`${lines}\n\n`]));

			const stream = await transportr.getEventStream('/events');
			await expect(async () => {
				for await (const _item of stream) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit/);
		});

		it('should cancel an oversized SSE reader once', async () => {
			const transportr = new Transportr('https://api.example.com');
			const tracked = createTrackedStream([`data: ${'x'.repeat(1024 * 1024)}\n\n`], false);
			mockFetch.mockResolvedValueOnce(new Response(tracked.stream, { headers: { 'content-type': 'text/event-stream' } }));

			const stream = await transportr.getEventStream('/events');
			await expect(async () => {
				for await (const _item of stream) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit/);
			expect(tracked.cancel).toHaveBeenCalledOnce();
		});
	});

	describe('NDJSON byte limits (INC-04)', () => {
		it('should accept an exact custom byte limit across a multibyte boundary', async () => {
			const transportr = new Transportr('https://api.example.com');
			const record = JSON.stringify('é');
			mockFetch.mockResolvedValueOnce(new Response(createStream([record]), { headers: { 'content-type': 'application/x-ndjson' } }));
			const records = [];
			for await (const item of await transportr.getJsonStream('/export', { maxStreamRecordBytes: new TextEncoder().encode(record).byteLength })) { records.push(item) }
			expect(records).toEqual(['é']);
		});

		it('should accept an exact ASCII boundary for terminated and unterminated records', async () => {
			const transportr = new Transportr('https://api.example.com');
			const record = JSON.stringify('a'.repeat(1024 * 1024 - 2));
			mockFetch.mockResolvedValueOnce(new Response(createStream([`${record}\n`]), { headers: { 'content-type': 'application/x-ndjson' } }));
			const terminated = [];
			for await (const item of await transportr.getJsonStream('/export')) { terminated.push(item) }
			expect(terminated).toHaveLength(1);

			mockFetch.mockResolvedValueOnce(new Response(createStream([record]), { headers: { 'content-type': 'application/x-ndjson' } }));
			const unterminated = [];
			for await (const item of await transportr.getJsonStream('/export')) { unterminated.push(item) }
			expect(unterminated).toHaveLength(1);
		});

		it('should enforce multibyte byte limits and allow many short lines', async () => {
			const transportr = new Transportr('https://api.example.com');
			const oversized = JSON.stringify('é'.repeat(524288));
			mockFetch.mockResolvedValueOnce(new Response(createStream([oversized]), { headers: { 'content-type': 'application/x-ndjson' } }));
			await expect(async () => {
				for await (const _item of await transportr.getJsonStream('/export')) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit/);

			const lines = Array.from({ length: 10000 }, (_, index) => JSON.stringify({ index })).join('\n');
			mockFetch.mockResolvedValueOnce(new Response(createStream([lines]), { headers: { 'content-type': 'application/x-ndjson' } }));
			let count = 0;
			for await (const _item of await transportr.getJsonStream('/export')) { count++ }
			expect(count).toBe(10000);
		});

		it('should cancel an oversized NDJSON reader once before joining a giant chunk', async () => {
			const transportr = new Transportr('https://api.example.com');
			const tracked = createTrackedStream(['a'.repeat(1024 * 1024 + 1)], false);
			mockFetch.mockResolvedValueOnce(new Response(tracked.stream, { headers: { 'content-type': 'application/x-ndjson' } }));

			await expect(async () => {
				for await (const _item of await transportr.getJsonStream('/export')) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit/);
			expect(tracked.cancel).toHaveBeenCalledOnce();
		});
	});

	describe('SSE edge cases', () => {
		it('should handle field without colon (bare field name)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['event\ndata: payload\n\n']));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.event).toBe('');
			expect(events[0]!.data).toBe('payload');
		});

		it('should parse CRLF terminated SSE events (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'event: test\r\ndata: crlf-data\r\nid: 101\r\nretry: 3000\r\n\r\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]).toEqual({
				event: 'test',
				data: 'crlf-data',
				id: '101',
				retry: 3000
			});
		});

		it('should ignore id with NUL byte and reset id with empty id field (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'id: valid-1\ndata: first\n\n',
				'id: invalid\0null\ndata: second\n\n',
				'id:\ndata: third\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toHaveLength(3);
			expect(events[0]!.id).toBe('valid-1');
			expect(events[1]!.id).toBe('valid-1'); // persistent previous id because NUL was ignored
			expect(events[2]!.id).toBe(''); // reset by empty id:
		});

		it('should parse only digit-only retry values (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'retry: 5000ms\ndata: one\n\n',
				'retry: 2500\ndata: two\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toHaveLength(2);
			expect(events[0]!.retry).toBeUndefined(); // ignored invalid
			expect(events[1]!.retry).toBe(2500);
		});

		it('should not carry retry into later events without a retry field', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'retry: 2500\ndata: first\n\n',
				'data: second\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([
				{ event: 'message', data: 'first', id: '', retry: 2500 },
				{ event: 'message', data: 'second', id: '', retry: undefined }
			]);
		});

		it('should not dispatch a data-less event block (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'event: ping\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toHaveLength(0);
		});

		it.each(['\n', '\r\n', '\r'])('should parse %j line terminators (STREAM-1)', async (terminator) => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				`event: custom${terminator}data: value${terminator}${terminator}`
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([{ event: 'custom', data: 'value', id: '', retry: undefined }]);
		});

		it('should handle a CRLF split across chunks and a trailing CR (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: split\r',
				'\ndata: trailing\r',
				'\r'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([{ event: 'message', data: 'split\ntrailing', id: '', retry: undefined }]);
		});

		it('should treat a CR at a chunk boundary as a line break when the next chunk is not LF', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([ 'data: first\r', new Uint8Array(0), 'data: second\n\n' ]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) { events.push(event) }

			expect(events).toEqual([{ event: 'message', data: 'first\nsecond', id: '', retry: undefined }]);
		});

		it('should detect a double-newline delimiter split across chunks', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: first\n',
				'\ndata: second\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([
				{ event: 'message', data: 'first', id: '', retry: undefined },
				{ event: 'message', data: 'second', id: '', retry: undefined }
			]);
		});

		it('should ignore a BOM split across UTF-8 chunks (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				new Uint8Array([0xef]), new Uint8Array([0xbb]), new Uint8Array([0xbf, ...new TextEncoder().encode('data: utf8\n\n')])
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([{ event: 'message', data: 'utf8', id: '', retry: undefined }]);
		});

		it('should distinguish an empty event type and empty data field (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'event:\ndata:\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([{ event: '', data: '', id: '', retry: undefined }]);
		});

		it('should discard an incomplete data block at EOF per WHATWG (STREAM-1)', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: complete\n\n', 'data: incomplete\n']));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toEqual([{ event: 'message', data: 'complete', id: '', retry: undefined }]);
		});

		it('should throw error when stream record exceeds 1 MB limit (STREAM-2)', async () => {
			const transportr = new Transportr('https://api.example.com');
			const oversizedChunk = 'a'.repeat(1024 * 1024 + 10);
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				`data: ${oversizedChunk}`
			]));

			const stream = await transportr.getEventStream('/events');
			await expect(async () => {
				for await (const _item of stream) { /* consume */ }
			}).rejects.toThrow(/exceeds maximum limit/);
		});

		it('should skip empty default events', async () => {
			const transportr = new Transportr('https://api.example.com');
			// First event has no data and default event type → skipped
			// Second event has data → emitted
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['retry: abc\n\n', 'data: real\n\n']));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('real');
		});

		it('should allow early break from SSE stream via return()', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse([
				'data: first\n\n',
				'data: second\n\n',
				'data: third\n\n'
			]));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events')) {
				events.push(event);
				break;
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('first');
		});
	});

	describe('NDJSON edge cases', () => {
		it('should allow early break from NDJSON stream via return()', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"a":1}\n', '{"a":2}\n', '{"a":3}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: { a: number }[] = [];
			for await (const record of await transportr.getJsonStream<{ a: number }>('/export')) {
				records.push(record);
				break;
			}

			expect(records).toHaveLength(1);
			expect(records[0]!.a).toBe(1);
		});

		it('should reject malformed JSON and release a failed reader', async () => {
			const transportr = new Transportr('https://api.example.com');
			const body = new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(new TextEncoder().encode('{"valid":true}\nnot-json\n'));
					controller.close();
				}
			});
			const response = new Response(body, { headers: { 'content-type': 'application/x-ndjson' } });
			mockFetch.mockResolvedValueOnce(response);

			const stream = await transportr.getJsonStream('/malformed');
			await expect(async () => {
				for await (const _record of stream) { /* consume */ }
			}).rejects.toThrow(SyntaxError);
			expect(body.locked).toBe(false);
		});

		it('should cancel the source when an active parsed stream iterator is closed', async () => {
			const transportr = new Transportr('https://api.example.com');
			const tracked = createTrackedStream([ '{"id":1}\n', '{"id":2}\n' ], false);
			mockFetch.mockResolvedValueOnce(new Response(tracked.stream, { headers: { 'content-type': 'application/x-ndjson' } }));

			const stream = await transportr.getJsonStream('/dispose');
			const iterator = stream[Symbol.asyncIterator]();
			await iterator.next();
			await iterator.return?.();
			await vi.waitFor(() => expect(tracked.cancel).toHaveBeenCalledOnce());
		});
	});

	describe('Streaming with hooks', () => {
		it('should run beforeRequest hooks on getEventStream', async () => {
			const hook = vi.fn();
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: ok\n\n']));

			const stream = await transportr.getEventStream('/events', {
				hooks: { beforeRequest: [hook] }
			});

			expect(hook).toHaveBeenCalledOnce();
			for await (const _event of stream as AsyncIterable<unknown>) { break }
		});

		it('should run afterResponse hooks on getEventStream', async () => {
			const hook = vi.fn((_response: Response) => undefined);
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: ok\n\n']));

			const stream = await transportr.getEventStream('/events', {
				hooks: { afterResponse: [hook] }
			});

			expect(hook).toHaveBeenCalledOnce();
			for await (const _event of stream as AsyncIterable<unknown>) { break }
		});

		it('should run beforeRequest hooks on getJsonStream', async () => {
			const hook = vi.fn();
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"a":1}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const stream = await transportr.getJsonStream('/export', {
				hooks: { beforeRequest: [hook] }
			});

			expect(hook).toHaveBeenCalledOnce();
			for await (const _record of stream as AsyncIterable<unknown>) { break }
		});

		it('should run afterResponse hooks on getJsonStream', async () => {
			const hook = vi.fn((_response: Response) => undefined);
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"a":1}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const stream = await transportr.getJsonStream('/export', {
				hooks: { afterResponse: [hook] }
			});

			expect(hook).toHaveBeenCalledOnce();
			for await (const _record of stream as AsyncIterable<unknown>) { break }
		});
	});

	describe('getEventStream with options as first argument', () => {
		it('should accept options object as the first argument without a path', async () => {
			const transportr = new Transportr('https://api.example.com/stream');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: hello\n\n']));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream({ method: 'GET' }) as AsyncIterable<ServerSentEvent>) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('hello');
		});
	});

	describe('getJsonStream with options as first argument', () => {
		it('should accept options object as the first argument without a path', async () => {
			const transportr = new Transportr('https://api.example.com/export');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream({ method: 'GET' }) as AsyncIterable<unknown>) {
				records.push(record);
			}

			expect(records).toHaveLength(1);
			expect(records[0]).toEqual({ id: 1 });
		});
	});

	describe('Stream error handling with default unwrap', () => {
		it('should throw HttpError from getEventStream when server returns error', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response('Unauthorized', {
				status: 401,
				statusText: 'Unauthorized'
			}));

			await expect(transportr.getEventStream('/events')).rejects.toThrow(HttpError);
		});

		it('should throw HttpError from getJsonStream when server returns error', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response('Server Error', {
				status: 500,
				statusText: 'Internal Server Error'
			}));

			await expect(transportr.getJsonStream('/export')).rejects.toThrow(HttpError);
		});
	});

	describe('Stream hooks returning values', () => {
		it('should apply beforeRequest hook result on getEventStream', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: ok\n\n']));

			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events', {
				hooks: {
					beforeRequest: [(_options, _url) => {
						return { searchParams: { key: 'value' } };
					}]
				}
			}) as AsyncIterable<ServerSentEvent>) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			const calledUrl = String(mockFetch.mock.lastCall![0]);
			expect(calledUrl).toContain('key=value');
		});

		it('should apply afterResponse hook result on getEventStream', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(createStreamingResponse(['data: original\n\n']));

			const replacementResponse = createStreamingResponse(['data: replaced\n\n']);
			const events: ServerSentEvent[] = [];
			for await (const event of await transportr.getEventStream('/events', {
				hooks: {
					afterResponse: [() => replacementResponse]
				}
			}) as AsyncIterable<ServerSentEvent>) {
				events.push(event);
			}

			expect(events).toHaveLength(1);
			expect(events[0]!.data).toBe('replaced');
		});

		it('should apply beforeRequest hook result on getJsonStream', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export', {
				hooks: {
					beforeRequest: [(_options, _url) => {
						return { searchParams: { page: '1' } };
					}]
				}
			}) as AsyncIterable<unknown>) {
				records.push(record);
			}

			expect(records).toHaveLength(1);
			const calledUrl = String(mockFetch.mock.lastCall![0]);
			expect(calledUrl).toContain('page=1');
		});

		it('should apply afterResponse hook result on getJsonStream', async () => {
			const transportr = new Transportr('https://api.example.com');
			mockFetch.mockResolvedValueOnce(new Response(
				createStream(['{"id":1}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			));

			const replacementResponse = new Response(
				createStream(['{"id":99}\n']),
				{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }
			);

			const records: unknown[] = [];
			for await (const record of await transportr.getJsonStream('/export', {
				hooks: {
					afterResponse: [() => replacementResponse]
				}
			}) as AsyncIterable<unknown>) {
				records.push(record);
			}

			expect(records).toHaveLength(1);
			expect(records[0]).toEqual({ id: 99 });
		});
	});
});
