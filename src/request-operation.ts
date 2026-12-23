import type { DisposableResponse } from './index.js';
import { abortEvent } from './internal-constants.js';
import type { SignalController } from './signal-controller.js';

type RequestFinalizer = (operation: RequestOperation, startTime: number, global: boolean) => void;

/** Owns one request's signal, response body, and terminal lifecycle events. */
export class RequestOperation {
	/** The most recently owned response, used to cancel replaced bodies. */
	#response: Response | undefined;
	/** Cancels the currently owned body. */
	#cancelBody: VoidFunction | undefined;
	/** True while a returned raw body still owns the operation. */
	#deferred = false;
	/** Prevents duplicate terminal cleanup and events. */
	#finished = false;
	/** The callback that removes ownership and publishes terminal events. */
	readonly #onFinish: RequestFinalizer;
	/** The managed signal controller for the operation. */
	readonly signalController: SignalController;
	/** Whether lifecycle events are published globally. */
	readonly global: boolean;
	/** The monotonic operation start timestamp. */
	readonly startTime: number;

	/**
	 * Creates and wires an operation owner.
	 * @param signalController The managed signal controller for the operation.
	 * @param global Whether lifecycle events are published globally.
	 * @param startTime The monotonic operation start timestamp.
	 * @param onFinish The callback that removes ownership and publishes terminal events.
	 */
	constructor(signalController: SignalController, global: boolean, startTime: number, onFinish: RequestFinalizer) {
		this.signalController = signalController;
		this.global = global;
		this.startTime = startTime;
		this.#onFinish = onFinish;
		signalController.onAbort(() => this.#cancelBody?.());
	}

	/**
	 * Starts owning a response body and releases any previously replaced body.
	 * @param response The response body to own.
	 */
	trackResponse(response: Response): void {
		if (this.#response && this.#response !== response) { void RequestOperation.cancelResponseBody(this.#response) }

		this.#response = response;
		this.#cancelBody = () => { void RequestOperation.cancelResponseBody(response) };
	}

	/**
	 * Takes ownership of a response reader used by a parsed stream.
	 * Cancelling the reader also finishes the operation, since a never-iterated stream has no other completion path.
	 * @param reader The response reader to cancel and release when the operation ends.
	 */
	trackReader(reader: ReadableStreamDefaultReader<Uint8Array>): void {
		let cancelled = false;
		this.#cancelBody = () => {
			if (cancelled) { return }

			cancelled = true;
			void reader.cancel().catch(() => {}).finally(() => { reader.releaseLock() });
			this.finish();
		};
	}

	/**
	 * Records a hook-provided response replacement.
	 * @param response The replacement response body to own.
	 */
	replaceResponse(response: Response): void {
		this.trackResponse(response);
	}

	/**
	 * Wraps a raw response body so ownership ends when it closes or is cancelled.
	 * @param response The raw response to wrap.
	 * @returns A response whose body completion releases operation ownership.
	 */
	wrapResponse<T extends Response>(response: T): T & DisposableResponse<unknown> {
		if (!response.body) {
			Object.defineProperty(response, 'dispose', { value: () => {}, writable: false });
			return response as T & DisposableResponse<unknown>;
		}

		const reader = response.body.getReader();
		this.#deferred = true;

		let released = false;
		const releaseReader = (): void => {
			if (!released) { released = true; reader.releaseLock() }
		};
		const cancelReader = (reason?: unknown): void => {
			if (released) { return }

			void reader.cancel(reason).catch(() => {}).finally(releaseReader);
		};

		const body = new ReadableStream<Uint8Array>({
			pull: async (controller) => {
				try {
					const result = await reader.read();
					if (result.done) {
						controller.close();
						releaseReader();
						this.finishBody();
					} else {
						controller.enqueue(result.value);
					}
				} catch (cause) {
					controller.error(cause);
					releaseReader();
					this.finishBody();
				}
			},
			cancel: (reason) => {
				cancelReader(reason);
				this.finishBody();
			}
		});

		this.#cancelBody = () => { cancelReader(); this.finishBody() };
		const wrapped = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers }) as T;

		for (const property of [ 'url', 'redirected', 'type' ] as const) {
			try { Object.defineProperty(wrapped, property, { value: response[property], writable: false }) } catch { /* ignore */ }
		}

		Object.defineProperty(wrapped, 'clone', {
			/**
			 * Clones the wrapped response while preserving response metadata.
			 * @returns A clone of the wrapped response.
			 */
			value: function(this: Response): Response {
				const clone = Response.prototype.clone.call(this);
				for (const property of [ 'url', 'redirected', 'type' ] as const) {
					try { Object.defineProperty(clone, property, { value: response[property], writable: false }) } catch { /* ignore */ }
				}
				return clone;
			},
			writable: false
		});

		Object.defineProperty(wrapped, 'dispose', {
			value: () => { this.#cancelBody?.() },
			writable: false
		});

		return wrapped as T & DisposableResponse<unknown>;
	}

	/** Finishes a non-deferred operation exactly once. */
	finish(): void {
		if (this.#finished || this.#deferred) { return }
		this.#finished = true;
		this.#cancelBody = undefined;
		this.#onFinish(this, this.startTime, this.global);
	}

	/** Ends deferred ownership after a raw body closes or is cancelled. */
	finishBody(): void {
		this.#deferred = false;
		this.finish();
	}

	/** Aborts the managed signal and its owned body. */
	abort(): void {
		const cancelBody = this.#cancelBody;
		this.signalController.abort(abortEvent());
		// An already-aborted external signal does not dispatch a second event.
		// In that case the listener above cannot release a body that was attached later.
		if (this.#cancelBody === cancelBody) { cancelBody?.() }
	}

	/**
	 * Cancels an abandoned response body without surfacing cancellation errors.
	 * @param response The response body to cancel.
	 */
	static async cancelResponseBody(response: Response): Promise<void> {
		try { await response.body?.cancel() } catch { /* ignore */ }
	}
}
