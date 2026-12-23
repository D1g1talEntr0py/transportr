import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HttpError } from '../src/http-error.js';
import { Transportr } from '../src/transportr.js';
import { startTestServer, type TestServer } from './scripts/server.js';

describe('Abort All', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });

	afterEach(() => {
		server.reset();
		Transportr.abortAll();
		vi.restoreAllMocks();
	});

	it('should cancel all requests when abortAll is called', async () => {
		const transportr = new Transportr(server.url);

		const abortEventListener = vi.fn();
		const allCompleteEventListener = vi.fn();
		const configuredEventListener = vi.fn();

		// Register listeners and save registrations for cleanup
		const abortRegistration = Transportr.register(Transportr.RequestEvent.ABORTED, abortEventListener);
		const allCompleteRegistration = Transportr.register(Transportr.RequestEvent.ALL_COMPLETE, allCompleteEventListener);
		const configuredRegistration = Transportr.register(Transportr.RequestEvent.CONFIGURED, configuredEventListener);

		try {
			// Start multiple slow requests
			const requests = [
				transportr.get('/delay/2000'),
				transportr.get('/delay/2000'),
				transportr.get('/delay/2000')
			];

			// Every request has registered its signal controller once it has been configured.
			await vi.waitFor(() => expect(configuredEventListener).toHaveBeenCalledTimes(3));

			Transportr.abortAll();

			const results = await Promise.allSettled(requests);

			// All requests should be rejected with the aborted status
			expect(results.every((result) => result.status === 'rejected' && (result.reason as HttpError).statusCode === 499)).toBe(true);

			// The abort events should have been triggered
			await vi.waitFor(() => expect(abortEventListener).toHaveBeenCalledTimes(3));

			// No ALL_COMPLETE event should fire since requests were aborted
			expect(allCompleteEventListener).not.toHaveBeenCalled();
		} finally {
			// Clean up event listeners
			Transportr.unregister(abortRegistration);
			Transportr.unregister(allCompleteRegistration);
			Transportr.unregister(configuredRegistration);
		}
	});

	it('should cancel a raw response body after headers are returned', async () => {
		const transportr = new Transportr(server.url);
		let bodyCancelled = false;
		let bodyController: ReadableStreamDefaultController<Uint8Array> | undefined;
		const completeListener = vi.fn();
		const allCompleteListener = vi.fn();
		const completeRegistration = Transportr.register(Transportr.RequestEvent.COMPLETE, completeListener);
		const allCompleteRegistration = Transportr.register(Transportr.RequestEvent.ALL_COMPLETE, allCompleteListener);
		const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ReadableStream({
			start(controller) { bodyController = controller },
			cancel() { bodyCancelled = true }
		}), { status: 200, headers: { 'content-type': 'text/plain' } }));

		try {
			const response = await transportr.request('/slow-body');
			expect(fetchSpy).toHaveBeenCalledTimes(1);
			expect(completeListener).not.toHaveBeenCalled();

			Transportr.abortAll();
			await vi.waitFor(() => expect(bodyCancelled).toBe(true));
			expect(response.body).toBeTruthy();
			expect(completeListener).not.toHaveBeenCalled();
			expect(allCompleteListener).not.toHaveBeenCalled();
		} finally {
			bodyController?.error(new Error('test cleanup'));
			Transportr.unregister(completeRegistration);
			Transportr.unregister(allCompleteRegistration);
		}
	});

	it('should release a raw response when the caller explicitly disposes it', async () => {
		const transportr = new Transportr(server.url);
		const cancel = vi.fn();
		const response = new Response(new ReadableStream({ cancel }), { status: 200 });
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);

		const ownedResponse = await transportr.request('/disposable');
		ownedResponse.dispose();
		ownedResponse.dispose();

		await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
	});

	it('should abort only operations owned by the instance', async () => {
		const first = new Transportr(server.url);
		const second = new Transportr(server.url);
		let call = 0;
		vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => new Promise((resolve, reject) => {
			call++;
			const signal = init?.signal;
			if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
			if (call === 1) {
				signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
			} else {
				setTimeout(() => resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })), 10);
			}
		}));
		const firstRequest = first.get('/delay/2000');
		const secondRequest = second.get('/delay/2000');

		await vi.waitFor(() => expect(call).toBe(2));
		first.abortAll();

		await expect(firstRequest).rejects.toThrow();
		await expect(secondRequest).resolves.toBeDefined();
	});

	it('should abort a deferred request created in the same tick, through the normal abort path', async () => {
		const transportr = new Transportr(server.url);
		const abortListener = vi.fn();
		const abortRegistration = Transportr.register(Transportr.RequestEvent.ABORTED, abortListener);

		try {
			const request = transportr.get('/json').json();
			Transportr.abortAll();

			await expect(request).rejects.toMatchObject({ statusCode: 499 });
			expect(abortListener).toHaveBeenCalledOnce();
			expect(server.requests).toHaveLength(0);
		} finally {
			Transportr.unregister(abortRegistration);
		}
	});

	it('should abort only deferred requests owned by the instance, and not requests created afterwards', async () => {
		const first = new Transportr(server.url);
		const second = new Transportr(server.url);

		const firstRequest = first.post('/echo', { a: 1 });
		const secondRequest = second.get('/json');
		first.abortAll();
		const laterRequest = first.get('/json');

		await expect(firstRequest).rejects.toMatchObject({ statusCode: 499 });
		await expect(secondRequest).resolves.toEqual({ id: '1', firstName: 'Miles', lastName: 'Davis' });
		await expect(laterRequest).resolves.toEqual({ id: '1', firstName: 'Miles', lastName: 'Davis' });
	});
});
