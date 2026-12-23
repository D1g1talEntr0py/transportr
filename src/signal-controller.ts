import { SignalErrors, SignalEvents, abortEvent, timeoutEvent } from './internal-constants.js';
import type { AbortOptions, AbortEvent, AbortSignalEvent } from './index.js';

/** Options for adding event listeners */
const eventListenerOptions: AddEventListenerOptions = { once: true, passive: true };

/** Class representing a controller for abort signals, allowing for aborting requests and handling timeout events */
export class SignalController implements EventListenerObject {
	readonly #abortSignal;
	readonly #abortController = new AbortController();
	readonly #timeoutTarget = new EventTarget();
	readonly #events = new Map<string, Set<EventListenerOrEventListenerObject>>();

	/**
	 * Creates a new SignalController instance.
	 * @param options - The options for the SignalController.
	 * @param options.signal - The signal to listen for abort events. Defaults to the internal abort signal.
	 * @param options.timeout - The timeout value in milliseconds. Defaults to Infinity.
	 * @throws {RangeError} If the timeout value is negative.
	 */
	constructor({ signal, timeout = Infinity }: AbortOptions = {}) {
		if (timeout < 0) { throw new RangeError('The timeout cannot be negative') }

		this.#abortSignal = this.#composeSignal(timeout, signal);

		// Listen for every composite abort because any input signal can carry a TimeoutError reason.
		this.onAbort(this);
	}

	/**
	 * Handles the 'abort' event. If the event is caused by a timeout, the 'timeout' event is dispatched.
	 * @param event The event to abort with
	 */
	handleEvent({ target }: AbortSignalEvent): void {
		if (SignalController.#isTimeout((target === null ? this.#abortSignal : target).reason)) {
			this.#timeoutTarget.dispatchEvent(timeoutEvent());
		}
	}

	/**
	 * Gets the signal. This signal will be able to abort the request, but will not be notified if the request is aborted by the timeout.
	 * @returns The signal
	 */
	get signal(): AbortSignal {
		return this.#abortSignal;
	}

	/**
	 * Adds an event listener for the 'abort' event.
	 *
	 * @param eventListener The listener to add
	 * @returns The SignalController
	 */
	onAbort(eventListener: EventListenerOrEventListenerObject): SignalController {
		return this.#addEventListener(SignalEvents.ABORT, eventListener);
	}

	/**
	 * Adds an event listener for the 'timeout' event.
	 *
	 * @param eventListener The listener to add
	 * @returns The SignalController
	 */
	onTimeout(eventListener: EventListenerOrEventListenerObject): SignalController {
		return this.#addEventListener(SignalEvents.TIMEOUT, eventListener);
	}

	/**
	 * Aborts the signal with an `AbortError` DOMException reason, so fetch rejections carry an Error whose name maps to the aborted status.
	 *
	 * @param event The event to abort with
	 */
	abort(event: AbortEvent = abortEvent()): void {
		this.#abortController.abort(new DOMException('The operation was aborted.', event.detail?.cause ?? SignalErrors.ABORT));
	}

	/**
	 * Removes all event listeners from the signal.
	 *
	 * @returns The SignalController
	 */
	destroy(): SignalController {
		for (const [ type, eventListeners ] of this.#events) {
			const target = type === SignalEvents.TIMEOUT ? this.#timeoutTarget : this.#abortSignal;
			for (const eventListener of eventListeners) { target.removeEventListener(type, eventListener, eventListenerOptions) }
		}

		this.#events.clear();

		return this;
	}

	/**
	 * Creates a composite abort signal that combines the internal abort signal, an optional external signal, and an optional timeout.
	 * @param timeout The timeout value in milliseconds
	 * @param signal The external abort signal to include
	 * @returns The composite abort signal
	 */
	#composeSignal(timeout: number, signal?: AbortSignal | null) {
		const hasExternal = signal != null;
		const hasTimeout = timeout !== Infinity;

		if (!hasExternal && !hasTimeout) { return this.#abortController.signal }

		const signals: AbortSignal[] = [ this.#abortController.signal ];

		if (hasExternal) { signals.push(signal) }

		if (hasTimeout) { signals.push(AbortSignal.timeout(timeout)) }

		return AbortSignal.any(signals);
	}

	/**
	 * Adds an event listener for the specified event type.
	 *
	 * @param type The event type to listen for
	 * @param eventListener The listener to add
	 * @returns The SignalController
	 */
	#addEventListener(type: string, eventListener: EventListenerOrEventListenerObject) {
		const target = type === SignalEvents.TIMEOUT ? this.#timeoutTarget : this.#abortSignal;
		target.addEventListener(type, eventListener, eventListenerOptions);
		let eventListeners = this.#events.get(type);

		if (eventListeners === undefined) { this.#events.set(type, eventListeners = new Set()) }

		eventListeners.add(eventListener);

		if (this.#abortSignal.aborted) {
			const event = type === SignalEvents.ABORT ? abortEvent() : SignalController.#isTimeout(this.#abortSignal.reason) ? timeoutEvent() : undefined;

			if (event) {
				if (typeof eventListener === 'function') {
					eventListener(event);
				} else {
					eventListener.handleEvent(event);
				}

				target.removeEventListener(type, eventListener, eventListenerOptions);
			}
		}

		return this;
	}

	/**
	 * Checks whether an abort reason represents a timeout.
	 * @param reason The abort reason.
	 * @returns True if the reason is a TimeoutError DOMException.
	 */
	static #isTimeout(reason: unknown): boolean {
		return reason !== null && typeof reason === 'object' && 'name' in reason && reason.name === SignalErrors.TIMEOUT
			&& (reason instanceof DOMException || Object.prototype.toString.call(reason) === '[object DOMException]');
	}

	/**
	 * A String value that is used in the creation of the default string
	 * description of an object. Called by the built-in method {@link Object.prototype.toString}.
	 *
	 * @returns The default string description of this object.
	 */
	get [Symbol.toStringTag](): string {
		return 'SignalController';
	}
}
