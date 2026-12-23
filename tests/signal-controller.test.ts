import { describe, expect, it, vi } from 'vitest';
import { SignalController } from '../src/signal-controller.js';

describe('SignalController', () => {
	it('should create a SignalController instance with default values', () => {
		const signalController = new SignalController();

		expect(signalController).toBeInstanceOf(SignalController);
		expect(signalController.signal).toBeInstanceOf(AbortSignal);
	});

	it('should throw a RangeError if the timeout is negative', () => {
		expect(() => new SignalController({ timeout: -1 })).toThrow(RangeError);
	});

	it('should create a SignalController instance with a custom signal and timeout', () => {
		const signal = new AbortController().signal;
		const timeout = 5000;

		const signalController = new SignalController({ signal, timeout });

		expect(signalController).toBeInstanceOf(SignalController);
		expect(signalController.signal).toBeInstanceOf(AbortSignal);
	});

	it('should add an event listener for the "abort" event', () => {
		const signalController = new SignalController();
		const eventListener = vi.fn();

		signalController.onAbort(eventListener);

		expect(eventListener).toHaveBeenCalledTimes(0);

		signalController.abort();

		expect(eventListener).toHaveBeenCalledTimes(1);
	});

	it('should abort with a TimeoutError reason when the timeout elapses', async () => {
		const signalController = new SignalController({ timeout: 50 });
		const abortListener = vi.fn();
		const timeoutListener = vi.fn();

		signalController.onAbort(abortListener);
		signalController.onTimeout(timeoutListener);

		expect(abortListener).toHaveBeenCalledTimes(0);

		await vi.waitFor(() => expect(abortListener).toHaveBeenCalledTimes(1));

		expect(timeoutListener).toHaveBeenCalledOnce();
		expect(signalController.signal.aborted).toBe(true);
		expect((signalController.signal.reason as Error).name).toBe('TimeoutError');
	});

	it('should abort the signal', () => {
		const signalController = new SignalController();
		const eventListener = vi.fn();

		signalController.onAbort(eventListener);

		expect(eventListener).toHaveBeenCalledTimes(0);

		signalController.abort();

		expect(eventListener).toHaveBeenCalledTimes(1);
	});

	it('should remove all event listeners from the signal', () => {
		const signalController = new SignalController();
		const eventListener = vi.fn();

		signalController.onAbort(eventListener);

		expect(eventListener).toHaveBeenCalledTimes(0);

		signalController.destroy();

		signalController.abort();

		expect(eventListener).toHaveBeenCalledTimes(0);
	});

	it('should make repeated destroy calls harmless when no listeners were registered', () => {
		const signalController = new SignalController({ timeout: 1000 });

		expect(signalController.destroy()).toBe(signalController);
		expect(signalController.destroy()).toBe(signalController);
	});

	it('should remove the same callback registered for abort and timeout', () => {
		const signalController = new SignalController({ timeout: 1000 });
		const listener = vi.fn();

		signalController.onAbort(listener).onTimeout(listener).destroy();
		signalController.abort();

		expect(listener).not.toHaveBeenCalled();
	});

	it('should track each callback once per event type', () => {
		const signalController = new SignalController();
		const listener = vi.fn();

		signalController.onAbort(listener).onAbort(listener);
		signalController.abort();

		expect(listener).toHaveBeenCalledOnce();
	});

	it('should output the value of the toStringTag property as "[object SignalController]"', () => {
		const signalController = new SignalController();

		expect(Object.prototype.toString.call(signalController)).toBe('[object SignalController]');
	});

	it('should not dispatch timeout event after manual abort', async () => {
		const signalController = new SignalController({ timeout: 150 });
		const timeoutListener = vi.fn();
		const abortListener = vi.fn();

		signalController.onTimeout(timeoutListener);
		signalController.onAbort(abortListener);

		// Manually abort before the timeout fires
		signalController.abort();

		// Wait long enough for the timeout to have fired if it were going to
		await new Promise(resolve => setTimeout(resolve, 300));

		expect(abortListener).toHaveBeenCalledTimes(1);
		expect(timeoutListener).toHaveBeenCalledTimes(0);
	}, 5000);

	describe('external signals', () => {
		it('should notify a late abort listener when the external signal is already aborted', () => {
			const externalController = new AbortController();
			externalController.abort();
			const signalController = new SignalController({ signal: externalController.signal });
			const abortListener = vi.fn();

			signalController.onAbort(abortListener);

			expect(abortListener).toHaveBeenCalledOnce();
			expect(abortListener.mock.calls[0]![0].type).toBe('abort');
		});

		it('should notify a late timeout listener for an already timed-out signal', () => {
			const externalController = new AbortController();
			externalController.abort(new DOMException('The operation timed out', 'TimeoutError'));
			const signalController = new SignalController({ signal: externalController.signal });
			const timeoutListener = vi.fn();

			signalController.onTimeout(timeoutListener);

			expect(timeoutListener).toHaveBeenCalledOnce();
			expect(timeoutListener.mock.calls[0]![0].type).toBe('timeout');
		});

		it('should not notify existing abort listeners when a late listener is added', () => {
			const externalController = new AbortController();
			externalController.abort();
			const signalController = new SignalController({ signal: externalController.signal });
			const existingListener = vi.fn();
			const lateListener = vi.fn();

			signalController.onAbort(existingListener);
			signalController.onAbort(lateListener);

			expect(existingListener).toHaveBeenCalledOnce();
			expect(lateListener).toHaveBeenCalledOnce();
		});

		it('should not dispatch a timeout event to a late listener when the abort was not a timeout', () => {
			const externalController = new AbortController();
			externalController.abort(new Error('cancelled'));
			const signalController = new SignalController({ signal: externalController.signal });
			const dispatchEvent = vi.spyOn(signalController.signal, 'dispatchEvent').mockReturnValue(true);

			signalController.onTimeout(vi.fn<(event: Event) => void>());

			expect(dispatchEvent).not.toHaveBeenCalled();
		});

		it('should not treat an ordinary error named TimeoutError as a timeout', () => {
			const externalController = new AbortController();
			const error = new Error('not a DOMException');
			error.name = 'TimeoutError';
			externalController.abort(error);
			const signalController = new SignalController({ signal: externalController.signal });
			const timeoutListener = vi.fn();

			signalController.onTimeout(timeoutListener);

			expect(timeoutListener).not.toHaveBeenCalled();
		});

		it('should abort when an external signal aborts and no timeout is configured', () => {
			const externalController = new AbortController();
			const signalController = new SignalController({ signal: externalController.signal });
			const abortListener = vi.fn();

			signalController.onAbort(abortListener);
			externalController.abort();

			expect(abortListener).toHaveBeenCalledTimes(1);
			expect(signalController.signal.aborted).toBe(true);
		});

		it('should treat an infinite timeout as no timeout', () => {
			const externalController = new AbortController();
			const signalController = new SignalController({ signal: externalController.signal, timeout: Infinity });
			const timeoutListener = vi.fn();

			signalController.onTimeout(timeoutListener);
			externalController.abort();

			expect(signalController.signal.aborted).toBe(true);
			expect(timeoutListener).toHaveBeenCalledTimes(0);
		});

		it('should not dispatch a timeout event when an external signal aborts before the timeout', async () => {
			const externalController = new AbortController();
			const signalController = new SignalController({ signal: externalController.signal, timeout: 5000 });
			const timeoutListener = vi.fn();
			const abortListener = vi.fn();

			signalController.onTimeout(timeoutListener);
			signalController.onAbort(abortListener);

			externalController.abort(new Error('caller changed their mind'));

			await vi.waitFor(() => expect(abortListener).toHaveBeenCalledTimes(1));

			expect(timeoutListener).toHaveBeenCalledTimes(0);
			expect((signalController.signal.reason as Error).message).toBe('caller changed their mind');
		});

		it('should still allow destroy to remove listeners on a composite signal', () => {
			const externalController = new AbortController();
			const signalController = new SignalController({ signal: externalController.signal });
			const abortListener = vi.fn();

			signalController.onAbort(abortListener).destroy();
			externalController.abort();

			expect(abortListener).toHaveBeenCalledTimes(0);
		});
	});
});
