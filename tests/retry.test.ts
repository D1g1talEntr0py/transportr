import { afterEach, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { HttpError } from '../src/http-error.js';

describe('Retry', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	describe('normalizeRetryOptions (via _request behavior)', () => {
		it('should not retry by default', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 500, statusText: 'Internal Server Error' })
			);

			const transportr = new Transportr('http://example.com');

			await expect(transportr.getJson('/test')).rejects.toThrow(HttpError);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should retry with numeric shorthand', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/test', { retry: 2 });

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(result).toEqual({ ok: true });
		});

		it('should retry with object options', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 429, statusText: 'Too Many Requests' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/test', {
				retry: { limit: 3, statusCodes: [429], delay: 10, backoffFactor: 1 }
			});

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(result).toEqual({ ok: true });
		});

		it('should accept instance-level function delays and hooks', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));
			const delay = vi.fn(() => 1);
			const beforeRequest = vi.fn();

			const transportr = new Transportr('http://example.com', { retry: { limit: 1, delay }, hooks: { beforeRequest: [ beforeRequest ] } });
			const result = await transportr.getJson('/test');

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(delay).toHaveBeenCalledWith(1);
			expect(beforeRequest).toHaveBeenCalled();
			expect(result).toEqual({ ok: true });
		});
	});

	describe('retry limit enforcement', () => {
		it('should not exceed retry limit', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValue(new Response(null, { status: 503, statusText: 'Service Unavailable' }));

			const transportr = new Transportr('http://example.com');

			await expect(transportr.getJson('/test', {
				retry: { limit: 2, delay: 1, backoffFactor: 1 }
			})).rejects.toThrow(HttpError);

			// 1 initial + 2 retries = 3 total
			expect(fetchSpy).toHaveBeenCalledTimes(3);
		});

		it('should stop retrying on success', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 500, statusText: 'Internal Server Error' }))
				.mockResolvedValueOnce(new Response(null, { status: 502, statusText: 'Bad Gateway' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/test', {
				retry: { limit: 5, delay: 1, backoffFactor: 1 }
			});

			expect(fetchSpy).toHaveBeenCalledTimes(3);
			expect(result).toEqual({ ok: true });
		});
	});

	describe('status code filtering', () => {
		it('should cancel an abandoned retry response body before the next attempt', async () => {
			let cancelled = false;
			const firstBody = new ReadableStream<Uint8Array>({
				start(controller) { controller.enqueue(new Uint8Array([ 1 ])) },
				cancel() { cancelled = true }
			});
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(firstBody, { status: 503 }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const result = await new Transportr('http://example.com').getJson('/test', {
				retry: { limit: 1, delay: 1, backoffFactor: 1 }
			});

			expect(result).toEqual({ ok: true });
			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(cancelled).toBe(true);
		});

		it('should not retry when a beforeError hook throws for an HTTP error', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('Bad Request', { status: 400, statusText: 'Bad Request' })
			);
			const beforeError = vi.fn(() => { throw new Error('hook failed') });

			const transportr = new Transportr('http://example.com');
			const error = await transportr.getJson('/test', {
				retry: { limit: 2, delay: 1, backoffFactor: 1 },
				hooks: { beforeError: [ beforeError ] }
			}).catch((cause: unknown) => cause);

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			expect(beforeError).toHaveBeenCalledTimes(1);
			expect(error).toBeInstanceOf(HttpError);
			expect((error as HttpError).statusCode).toBe(400);
			expect((error as HttpError).cause).toBeInstanceOf(Error);
		});

		it('should not retry non-retryable status codes', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValue(new Response(null, { status: 404, statusText: 'Not Found' }));

			const transportr = new Transportr('http://example.com');

			await expect(transportr.getJson('/test', {
				retry: { limit: 3, delay: 1, backoffFactor: 1 }
			})).rejects.toThrow(HttpError);

			// 404 is not in default retryStatusCodes, so no retries
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should cancel bodies when no response handler matches', async () => {
			let cancelled = false;
			const body = new ReadableStream<Uint8Array>({
				start(controller) { controller.enqueue(new Uint8Array([ 1 ])) },
				cancel() { cancelled = true }
			});
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, {
				status: 200,
				headers: { 'content-type': 'application/x-unknown' }
			}));

			await expect(new Transportr('http://example.com').get('/test')).resolves.toBeUndefined();
			expect(cancelled).toBe(true);
		});

		it('should retry custom status codes', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 418, statusText: "I'm a Teapot" }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/test', {
				retry: { limit: 2, statusCodes: [418], delay: 1, backoffFactor: 1 }
			});

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(result).toEqual({ ok: true });
		});
	});

	describe('method filtering', () => {
		it('should not retry POST by default', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValue(new Response(null, { status: 503, statusText: 'Service Unavailable' }));

			const transportr = new Transportr('http://example.com');

			await expect(transportr.post('/test', { data: 'test' }, {
				retry: { limit: 3, delay: 1, backoffFactor: 1 }
			})).rejects.toThrow(HttpError);

			// POST is not in default retryMethods, so no retries
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should retry POST when explicitly allowed', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ id: 1 }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.post('/test', { data: 'test' }, {
				retry: { limit: 2, methods: ['POST'], delay: 1, backoffFactor: 1 }
			}).json<{ id: number }>();

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(result).toEqual({ id: 1 });
		});

		it('should retry replayable PUT bodies after a 413 response', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 413, statusText: 'Payload Too Large' }))
				.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));

			await expect(new Transportr('http://example.com').put('/test', { value: 'replayable' }, {
				retry: { limit: 1, delay: 1, backoffFactor: 1 }
			})).resolves.toEqual({ ok: true });
			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});

		it('should not retry a default POST after a 413 response', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 413, statusText: 'Payload Too Large' })
			);

			await expect(new Transportr('http://example.com').post('/test', { value: 'body' }, {
				retry: { limit: 1, delay: 1, backoffFactor: 1 }
			})).rejects.toThrow(HttpError);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should not replay a consumed ReadableStream body', async () => {
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					controller.enqueue(new Uint8Array([ 1, 2, 3 ]));
					controller.close();
				}
			});
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				const reader = (init?.body as ReadableStream<Uint8Array>).getReader();
				await reader.read();
				await reader.read();
				return new Response(null, { status: 503, statusText: 'Service Unavailable' });
			});

			const transportr = new Transportr('http://example.com');
			await expect(transportr.put('/test', stream, {
				retry: { limit: 2, methods: [ 'PUT' ], delay: 1, backoffFactor: 1 }
			})).rejects.toThrow(HttpError);

			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});
	});

	describe('retry event', () => {
		it('should emit retry event on each retry attempt', async () => {
			vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(null, { status: 502, statusText: 'Bad Gateway' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const retryHandler = vi.fn();
			const transportr = new Transportr('http://example.com');
			const registration = transportr.register(Transportr.RequestEvent.RETRY, retryHandler);

			await transportr.getJson('/test', {
				retry: { limit: 3, delay: 1, backoffFactor: 1 }
			});

			expect(retryHandler).toHaveBeenCalledTimes(2);
			expect(retryHandler).toHaveBeenCalledWith(
				expect.any(CustomEvent),
				expect.objectContaining({ attempt: 1, status: 503, method: 'GET', path: '/test' })
			);
			expect(retryHandler).toHaveBeenCalledWith(
				expect.any(CustomEvent),
				expect.objectContaining({ attempt: 2, status: 502, method: 'GET', path: '/test' })
			);

			transportr.unregister(registration);
		});
	});

	describe('network error retry', () => {
		it('should retry on network errors', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockRejectedValueOnce(new TypeError('Failed to fetch'))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/test', {
				retry: { limit: 2, delay: 1, backoffFactor: 1 }
			});

			expect(fetchSpy).toHaveBeenCalledTimes(2);
			expect(result).toEqual({ ok: true });
		});

		it('should emit retry event on network error retry', async () => {
			vi.spyOn(globalThis, 'fetch')
				.mockRejectedValueOnce(new TypeError('Failed to fetch'))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const retryHandler = vi.fn();
			const transportr = new Transportr('http://example.com');
			const registration = transportr.register(Transportr.RequestEvent.RETRY, retryHandler);

			await transportr.getJson('/test', {
				retry: { limit: 2, delay: 1, backoffFactor: 1 }
			});

			expect(retryHandler).toHaveBeenCalledTimes(1);
			expect(retryHandler).toHaveBeenCalledWith(
				expect.any(CustomEvent),
				expect.objectContaining({ attempt: 1, error: 'Failed to fetch', method: 'GET', path: '/test' })
			);

			transportr.unregister(registration);
		});
	});

	describe('delay and backoff', () => {
		it('should apply exponential backoff', async () => {
			vi.useFakeTimers();
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const transportr = new Transportr('http://example.com');
			const result = transportr.getJson('/test', { retry: { limit: 3, delay: 100, backoffFactor: 2 } });
			await vi.advanceTimersByTimeAsync(100);
			await vi.advanceTimersByTimeAsync(200);
			await expect(result).resolves.toEqual({ ok: true });

			expect(fetchSpy).toHaveBeenCalledTimes(3);
		});

		it('should respect Retry-After numeric header (RETRY-1)', async () => {
			vi.useFakeTimers();
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, {
					status: 429,
					statusText: 'Too Many Requests',
					headers: { 'retry-after': '3' }
				}))
				.mockResolvedValueOnce(new Response('{"ok":true}', {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const result = new Transportr('http://example.com').getJson('/test', { retry: 1 });
			await vi.advanceTimersByTimeAsync(2999);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(1);
			await expect(result).resolves.toEqual({ ok: true });

			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});

		it('should parse Retry-After dates and reject numeric prefixes', async () => {
			vi.useFakeTimers();
			const now = new Date('2026-01-01T00:00:00.000Z');
			vi.setSystemTime(now);
			const retryDate = new Date(now.getTime() + 3000).toUTCString();
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, headers: { 'retry-after': retryDate } }))
				.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));

			const result = new Transportr('http://example.com').getJson('/test', { retry: 1 });
			await vi.advanceTimersByTimeAsync(2999);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
			await vi.advanceTimersByTimeAsync(1);
			await expect(result).resolves.toEqual({ ok: true });
			expect(fetchSpy).toHaveBeenCalledTimes(2);

			vi.restoreAllMocks();
			vi.useRealTimers();
			const secondFetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, headers: { 'retry-after': '3x' } }))
				.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));
			await expect(new Transportr('http://example.com').getJson('/test', { retry: 1 })).resolves.toEqual({ ok: true });
			expect(secondFetchSpy).toHaveBeenCalledTimes(2);
		});

		it('should not retry after the delay exceeds the known timeout budget', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 503, headers: { 'retry-after': '60' } })
			);

			await expect(new Transportr('http://example.com').getJson('/test', { retry: 1, timeout: 100 })).rejects.toThrow(HttpError);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should retry when the delay exactly consumes the timeout budget', async () => {
			vi.useFakeTimers();
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503 }))
				.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));

			const result = new Transportr('http://example.com').getJson('/test', {
				retry: { limit: 1, delay: 100, backoffFactor: 1 },
				timeout: 100
			});

			await vi.advanceTimersByTimeAsync(100);
			await expect(result).resolves.toEqual({ ok: true });
			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});

		it('should allow retries with an infinite timeout budget', async () => {
			vi.useFakeTimers();
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503 }))
				.mockResolvedValueOnce(new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }));

			const result = new Transportr('http://example.com').getJson('/test', {
				retry: { limit: 1, delay: 100, backoffFactor: 1 },
				timeout: Infinity
			});

			await vi.advanceTimersByTimeAsync(100);
			await expect(result).resolves.toEqual({ ok: true });
			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});

		it.each([
			[ Number.NaN, 'limit' ],
			[ Number.POSITIVE_INFINITY, 'limit' ],
			[ 1.5, 'limit' ]
		])('should reject invalid retry %s', async (limit) => {
			await expect(new Transportr('http://example.com').get('/test', { retry: limit })).rejects.toMatchObject({ cause: expect.any(RangeError) });
		});

		it('should reject non-finite delay and backoff values', async () => {
			await expect(new Transportr('http://example.com').get('/test', { retry: { delay: Infinity } })).rejects.toMatchObject({ cause: expect.any(RangeError) });
			await expect(new Transportr('http://example.com').get('/test', { retry: { backoffFactor: Number.NaN } })).rejects.toMatchObject({ cause: expect.any(RangeError) });
		});

		it('should reject retry counts and delays outside safe timer boundaries', async () => {
			await expect(new Transportr('http://example.com').get('/test', { retry: Number.MAX_SAFE_INTEGER + 1 })).rejects.toMatchObject({ cause: expect.any(RangeError) });
			await expect(new Transportr('http://example.com').get('/test', { retry: { delay: 2_147_483_648 } })).rejects.toMatchObject({ cause: expect.any(RangeError) });
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
			await expect(new Transportr('http://example.com').get('/test', { retry: { delay: 2_147_000_000, backoffFactor: 2 } })).rejects.toThrow(HttpError);
		});

		it('should not retry when Retry-After exceeds the timer range', async () => {
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 503, headers: { 'retry-after': '999999999999999999999' } })
			);

			await expect(new Transportr('http://example.com').getJson('/test', { retry: 1 })).rejects.toThrow(HttpError);
			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should not retry when request is aborted (RETRY-1)', async () => {
			const abortController = new AbortController();
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
				abortController.abort();
				throw new DOMException('The operation was aborted', 'AbortError');
			});

			const transportr = new Transportr('http://example.com');
			await expect(transportr.getJson('/test', {
				signal: abortController.signal,
				retry: 3
			})).rejects.toThrow();

			expect(fetchSpy).toHaveBeenCalledTimes(1);
		});

		it('should cancel retry delay immediately when signal is aborted (RETRY-1)', async () => {
			const abortController = new AbortController();
			const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler) => {
				setTimeout(() => abortController.abort(), 0);
				if (typeof callback === 'function') {
					callback();
				}
				return 0 as any;
			}) as typeof setTimeout);

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 503, statusText: 'Service Unavailable' })
			);

			const transportr = new Transportr('http://example.com');
			const promise = transportr.getJson('/test', {
				signal: abortController.signal,
				retry: { limit: 3, delay: 10000, backoffFactor: 1 }
			});

			await expect(promise).rejects.toThrow();
			expect(setTimeoutSpy).toHaveBeenCalled();
		});

		it('should support custom delay function', async () => {
			const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((callback: TimerHandler) => {
				if (typeof callback === 'function') {
					callback();
				}
				return 0 as any;
			}) as typeof setTimeout);
			vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			const delayFn = vi.fn().mockReturnValue(50);
			const transportr = new Transportr('http://example.com');
			await transportr.getJson('/test', {
				retry: { limit: 2, delay: delayFn }
			});

			expect(delayFn).toHaveBeenCalledWith(1);
			expect(setTimeoutSpy).toHaveBeenCalled();
		});

		it('should reflect mutation of a reused retry options object', async () => {
			vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			}));

			const retry = { limit: 2, delay: 10 };
			const transportr = new Transportr('http://example.com');

			await transportr.getJson('/test', { retry });
			retry.limit = 0;
			await expect(transportr.getJson('/test', { retry })).resolves.toEqual({ ok: true });
		});

		it('should apply a cached retry configuration on a later failure', async () => {
			const retry = { limit: 2, delay: 10 };
			const transportr = new Transportr('http://example.com');

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			}));
			await transportr.getJson('/test', { retry });

			vi.restoreAllMocks();
			const fetchSpy = vi.spyOn(globalThis, 'fetch')
				.mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Service Unavailable' }))
				.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				}));

			await expect(transportr.getJson('/test', { retry })).resolves.toEqual({ ok: true });
			expect(fetchSpy).toHaveBeenCalledTimes(2);
		});
	});
});
