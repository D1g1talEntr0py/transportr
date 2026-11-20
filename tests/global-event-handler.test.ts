import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';
import { startTestServer, type TestServer } from './scripts/server.js';

describe('Global Event Handler', () => {
	let server: TestServer;

	beforeAll(async () => { server = await startTestServer() });
	afterAll(async () => { await server.close() });
	afterEach(() => { server.reset() });

	it('should trigger global event handlers for multiple requests', async () => {
		const transportr = new Transportr(server.url);

		const globalConfiguredEventHandler = vi.fn();
		const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, globalConfiguredEventHandler);

		try {
			expect(await transportr.getJson('/json')).toHaveProperty('lastName', 'Davis');
			expect(await transportr.getJson('/echo?id=14')).toHaveProperty('query', { id: '14' });

			expect(globalConfiguredEventHandler).toHaveBeenCalledTimes(2);
			expect(server.requests.map(({ pathname }) => pathname)).toEqual([ '/json', '/echo' ]);
		} finally {
			Transportr.unregister(registration);
		}
	});

	it('should stop notifying a handler once it is unregistered', async () => {
		const transportr = new Transportr(server.url);
		const handler = vi.fn();

		Transportr.unregister(Transportr.register(Transportr.RequestEvent.CONFIGURED, handler));
		await transportr.getJson('/json');

		expect(handler).not.toHaveBeenCalled();
	});

	it('should not notify global handlers when global is false (API-6)', async () => {
		const transportr = new Transportr(server.url);
		const globalConfiguredHandler = vi.fn();
		const globalSuccessHandler = vi.fn();
		const globalErrorHandler = vi.fn();
		const instanceConfiguredHandler = vi.fn();
		const instanceSuccessHandler = vi.fn();
		const instanceErrorHandler = vi.fn();

		const reg1 = Transportr.register(Transportr.RequestEvent.CONFIGURED, globalConfiguredHandler);
		const reg2 = Transportr.register(Transportr.RequestEvent.SUCCESS, globalSuccessHandler);
		const reg3 = Transportr.register(Transportr.RequestEvent.ERROR, globalErrorHandler);

		transportr.register(Transportr.RequestEvent.CONFIGURED, instanceConfiguredHandler);
		transportr.register(Transportr.RequestEvent.SUCCESS, instanceSuccessHandler);
		transportr.register(Transportr.RequestEvent.ERROR, instanceErrorHandler);

		try {
			// Successful request with global: false
			await transportr.getJson('/json', { global: false });

			expect(globalConfiguredHandler).not.toHaveBeenCalled();
			expect(globalSuccessHandler).not.toHaveBeenCalled();
			expect(instanceConfiguredHandler).toHaveBeenCalledTimes(1);
			expect(instanceSuccessHandler).toHaveBeenCalledTimes(1);

			// Failing request with global: false
			await expect(transportr.getJson('/status/500', { global: false })).rejects.toThrow();

			expect(globalErrorHandler).not.toHaveBeenCalled();
			expect(instanceErrorHandler).toHaveBeenCalledTimes(1);
		} finally {
			Transportr.unregister(reg1);
			Transportr.unregister(reg2);
			Transportr.unregister(reg3);
		}
	});
});
