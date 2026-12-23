import { afterEach, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../../src/transportr.js';

export const runEventContractTests = (realm: string): void => {
	describe(`Event contract (${realm})`, () => {
		afterEach(() => {
			vi.restoreAllMocks();
			Transportr.unregisterAll();
		});

		it('preserves listener order, context, registration shape, and unregister results', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }));
			const api = new Transportr('http://example.test');
			const order: string[] = [];
			const globalContext = { name: 'global' };
			const instanceContext = { name: 'instance' };
			const globalRegistration = Transportr.register(Transportr.RequestEvent.CONFIGURED, function(this: typeof globalContext, event, data) {
				expect(this).toBe(globalContext);
				expect(event).toBeInstanceOf(Event);
				expect(event.target).toBeInstanceOf(EventTarget);
				expect(data).toBeDefined();
				order.push('global');
			}, globalContext);
			const instanceRegistration = api.register(Transportr.RequestEvent.CONFIGURED, function(this: typeof instanceContext, event, data) {
				expect(this).toBe(instanceContext);
				expect(event).toBeInstanceOf(Event);
				expect(event.target).toBeInstanceOf(EventTarget);
				expect(data).toBeDefined();
				order.push('instance');
			}, instanceContext);

			expect(globalRegistration).toMatchObject({ eventName: Transportr.RequestEvent.CONFIGURED });
			expect(typeof globalRegistration.contextEventHandler.dispatch).toBe('function');
			expect(api.unregister(instanceRegistration)).toBe(true);
			expect(api.unregister(instanceRegistration)).toBe(false);

			const localRegistration = api.register(Transportr.RequestEvent.CONFIGURED, function(this: typeof instanceContext, event, data) {
				expect(this).toBe(instanceContext);
				expect(event).toBeInstanceOf(Event);
				expect(event.target).toBeInstanceOf(EventTarget);
				expect(data).toBeDefined();
				order.push('instance');
			}, instanceContext);

			await api.getJson('/events');

			expect(order).toEqual(['global', 'instance']);
			expect(Transportr.unregister(globalRegistration)).toBe(true);
			expect(api.unregister(localRegistration)).toBe(true);
		});

		it('logs listener errors without failing a request', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }));
			const log = vi.spyOn(console, 'error').mockImplementation(() => {});
			const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, () => { throw new Error('listener failed') });

			await expect(new Transportr('http://example.test').getJson('/events')).resolves.toEqual({ ok: true });

			expect(log).toHaveBeenCalledWith(expect.stringContaining('Error in event handler'), expect.objectContaining({ message: 'listener failed' }));
			Transportr.unregister(registration);
		});

		it('dispatches timeout events from active signals', async () => {
			vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => new Promise((_resolve, reject) => {
				const signal = init?.signal;
				if (!signal) {
					reject(new Error('Expected request signal'));

					return;
				}
				const abort = (): void => { reject(signal.reason) };
				if (signal.aborted) {
					abort();

					return;
				}
				signal.addEventListener('abort', abort, { once: true });
			}));

			for (const makeOptions of [ () => ({ timeout: 25 }), () => ({ signal: AbortSignal.timeout(25) }) ]) {
				const api = new Transportr('http://example.test');
				const globalTimeout = vi.fn();
				const instanceTimeout = vi.fn();
				const globalRegistration = Transportr.register(Transportr.RequestEvent.TIMEOUT, globalTimeout);
				const instanceRegistration = api.register(Transportr.RequestEvent.TIMEOUT, instanceTimeout);

				try {
					await expect(api.getJson('/timeout', makeOptions())).rejects.toMatchObject({ statusCode: 504 });

					expect(globalTimeout).toHaveBeenCalledOnce();
					expect(instanceTimeout).toHaveBeenCalledOnce();
				} finally {
					Transportr.unregister(globalRegistration);
					api.unregister(instanceRegistration);
				}
			}
		});

		it('keeps global event opt-out separate from global hooks', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }));
			const api = new Transportr('http://example.test');
			const globalEvent = vi.fn();
			const globalHook = vi.fn();
			const registration = Transportr.register(Transportr.RequestEvent.SUCCESS, globalEvent);
			Transportr.addHooks({ beforeRequest: [globalHook] });

			await api.getJson('/events', { global: false });

			expect(globalEvent).not.toHaveBeenCalled();
			expect(globalHook).toHaveBeenCalledOnce();
			Transportr.unregister(registration);
		});
	});
};
