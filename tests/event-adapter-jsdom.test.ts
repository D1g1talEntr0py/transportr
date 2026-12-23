// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { SignalController } from '../src/signal-controller.js';
import { runEventContractTests } from './scripts/event-contract.js';

runEventContractTests('jsdom');

it('notifies late timeout listeners for a native timeout signal', async () => {
	const signal = AbortSignal.timeout(1);
	await new Promise<void>((resolve) => { signal.addEventListener('abort', () => { resolve() }, { once: true }) });
	const controller = new SignalController({ signal });
	const listener = vi.fn();

	controller.onTimeout(listener);

	expect(listener).toHaveBeenCalledOnce();
	controller.destroy();
});
