import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { startTestServer, type TestServer } from './scripts/server.js';

describe('All Complete Event', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });
	afterEach(() => { server.reset() });

	it('should fire the all-complete event when all requests are complete', async () => {
		const transportr = new Transportr(server.url);

		const configuredEventListener = vi.fn();
		const configuredRegistration = Transportr.register(Transportr.RequestEvent.CONFIGURED, configuredEventListener);

		const successEventListener = vi.fn();
		const successRegistration = Transportr.register(Transportr.RequestEvent.SUCCESS, successEventListener);

		const errorEventListener = vi.fn();
		const errorRegistration = Transportr.register(Transportr.RequestEvent.ERROR, errorEventListener);

		const abortEventListener = vi.fn();
		const abortRegistration = Transportr.register(Transportr.RequestEvent.ABORTED, abortEventListener);

		const timeoutEventListener = vi.fn();
		const timeoutRegistration = Transportr.register(Transportr.RequestEvent.TIMEOUT, timeoutEventListener);

		const completeEventListener = vi.fn();
		const completeRegistration = Transportr.register(Transportr.RequestEvent.COMPLETE, completeEventListener);

		const allCompleteEventListener = vi.fn();
		const allCompleteRegistration = Transportr.register(Transportr.RequestEvent.ALL_COMPLETE, allCompleteEventListener);

		try {
			const results = await Promise.all([
				transportr.get('/json'),
				transportr.get('/json'),
				transportr.get('/json')
			]);

			expect(results).toHaveLength(3);
			expect(results.every((result) => (result as { id: string }).id === '1')).toBe(true);

			await vi.waitFor(() => expect(allCompleteEventListener).toHaveBeenCalledTimes(1));

			expect(configuredEventListener).toHaveBeenCalledTimes(3);
			expect(completeEventListener).toHaveBeenCalledTimes(3);
			expect(successEventListener).toHaveBeenCalledTimes(3);
			expect(errorEventListener).toHaveBeenCalledTimes(0);
			expect(abortEventListener).toHaveBeenCalledTimes(0);
			expect(timeoutEventListener).toHaveBeenCalledTimes(0);
		} finally {
			Transportr.unregister(configuredRegistration);
			Transportr.unregister(successRegistration);
			Transportr.unregister(errorRegistration);
			Transportr.unregister(abortRegistration);
			Transportr.unregister(timeoutRegistration);
			Transportr.unregister(completeRegistration);
			Transportr.unregister(allCompleteRegistration);
		}
	});

	it('should fire all-complete once per batch, not once per request', async () => {
		const transportr = new Transportr(server.url);
		const allCompleteEventListener = vi.fn();
		const registration = Transportr.register(Transportr.RequestEvent.ALL_COMPLETE, allCompleteEventListener);

		try {
			await transportr.get('/json');
			await vi.waitFor(() => expect(allCompleteEventListener).toHaveBeenCalledTimes(1));

			await transportr.get('/json');
			await vi.waitFor(() => expect(allCompleteEventListener).toHaveBeenCalledTimes(2));
		} finally {
			Transportr.unregister(registration);
		}
	});

	it('should dispatch timeout events for internal and caller timeout signals', async () => {
		for (const options of [ { timeout: 10 }, { signal: AbortSignal.timeout(10) } ]) {
			const transportr = new Transportr(server.url);
			const globalTimeoutListener = vi.fn();
			const instanceTimeoutListener = vi.fn();
			const globalRegistration = Transportr.register(Transportr.RequestEvent.TIMEOUT, globalTimeoutListener);
			const instanceRegistration = transportr.register(Transportr.RequestEvent.TIMEOUT, instanceTimeoutListener);

			try {
				await expect(transportr.getJson('/delay/100', options)).rejects.toMatchObject({ statusCode: 504 });

				expect(globalTimeoutListener).toHaveBeenCalledOnce();
				expect(instanceTimeoutListener).toHaveBeenCalledOnce();
			} finally {
				Transportr.unregister(globalRegistration);
				transportr.unregister(instanceRegistration);
			}
		}
	});

	it('should follow lifecycle event order: configured -> success -> complete -> all-complete (LIFE-1)', async () => {
		const transportr = new Transportr(server.url);
		const eventOrder: string[] = [];

		const r1 = Transportr.register(Transportr.RequestEvent.CONFIGURED, () => { eventOrder.push('configured') });
		const r2 = Transportr.register(Transportr.RequestEvent.SUCCESS, () => { eventOrder.push('success') });
		const r3 = Transportr.register(Transportr.RequestEvent.COMPLETE, () => { eventOrder.push('complete') });
		const r4 = Transportr.register(Transportr.RequestEvent.ALL_COMPLETE, () => { eventOrder.push('all-complete') });

		try {
			await transportr.get('/json');
			await vi.waitFor(() => expect(eventOrder).toContain('all-complete'));

			expect(eventOrder).toEqual(['configured', 'success', 'complete', 'all-complete']);
		} finally {
			Transportr.unregister(r1);
			Transportr.unregister(r2);
			Transportr.unregister(r3);
			Transportr.unregister(r4);
		}
	});
});
