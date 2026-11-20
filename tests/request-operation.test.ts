import { describe, expect, it, vi } from 'vitest';
import { RequestOperation } from '../src/request-operation.js';
import { SignalController } from '../src/signal-controller.js';

const createOperation = (): { operation: RequestOperation, onFinish: ReturnType<typeof vi.fn> } => {
	const onFinish = vi.fn();

	return { operation: new RequestOperation(new SignalController(), false, 0, onFinish), onFinish };
};

describe('RequestOperation', () => {
	describe('wrapResponse', () => {
		it('should defer finishing until the wrapped body is fully read', async () => {
			const { operation, onFinish } = createOperation();
			const wrapped = operation.wrapResponse(new Response('payload'));

			operation.finish();
			expect(onFinish).not.toHaveBeenCalled();

			expect(await wrapped.text()).toBe('payload');
			expect(onFinish).toHaveBeenCalledOnce();
		});

		it('should finish once and swallow a rejecting cancel when disposed', async () => {
			const unhandled = vi.fn();
			process.on('unhandledRejection', unhandled);

			try {
				const { operation, onFinish } = createOperation();
				const body = new ReadableStream<Uint8Array>({
					pull() {},
					cancel() { return Promise.reject(new Error('cancel failed')) }
				});
				const wrapped = operation.wrapResponse(new Response(body));

				wrapped.dispose();
				wrapped.dispose();
				await new Promise(resolve => setTimeout(resolve, 0));

				expect(onFinish).toHaveBeenCalledOnce();
				expect(unhandled).not.toHaveBeenCalled();
			} finally {
				process.off('unhandledRejection', unhandled);
			}
		});

		it('should release the source reader when the wrapped body is cancelled', async () => {
			const { operation, onFinish } = createOperation();
			const source = new Response(new ReadableStream<Uint8Array>({ pull() {} }));
			const sourceBody = source.body!;
			const wrapped = operation.wrapResponse(source);

			await wrapped.body!.cancel();
			await vi.waitFor(() => expect(sourceBody.locked).toBe(false));

			expect(onFinish).toHaveBeenCalledOnce();
		});

		it('should expose a no-op dispose for bodyless responses and finish normally', () => {
			const { operation, onFinish } = createOperation();
			const wrapped = operation.wrapResponse(new Response(null, { status: 204 }));

			expect(() => wrapped.dispose()).not.toThrow();
			operation.finish();
			expect(onFinish).toHaveBeenCalledOnce();
		});
	});

	describe('abort', () => {
		it('should cancel a tracked response body', async () => {
			const { operation } = createOperation();
			const cancel = vi.fn();
			operation.trackResponse(new Response(new ReadableStream<Uint8Array>({ pull() {}, cancel })));

			operation.abort();

			await vi.waitFor(() => expect(cancel).toHaveBeenCalled());
			expect(operation.signalController.signal.aborted).toBe(true);
		});
	});
});
