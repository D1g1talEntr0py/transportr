import type { RequestEventHandler } from './index.js';

type EventRegistration = {
	eventName: string,
	contextEventHandler: {
		dispatch: (event: Event, data?: unknown) => void
	}
};

/** Dispatches request events through a realm-native EventTarget while retaining the two-argument handler API. */
export class EventBus {
	readonly #target = new EventTarget();
	readonly #eventData = new WeakMap<Event, { event: Event, data: unknown }>();
	readonly #listeners = new Map<EventRegistration, EventListener>();

	/**
	 * Adds a listener and returns its removable registration handle.
	 * @param eventName The event name.
	 * @param handler The listener to invoke.
	 * @param context The listener's `this` value.
	 * @returns The registration handle.
	 */
	register(eventName: string, handler: RequestEventHandler, context?: unknown): EventRegistration {
		const boundContext = context === undefined ? handler : context;
		const contextEventHandler = {
			dispatch: (event: Event, data?: unknown): void => { handler.call(boundContext, event, data) }
		};
		const registration = { eventName, contextEventHandler };
		const listener: EventListener = event => {
			try {
				const payload = this.#eventData.get(event);
				contextEventHandler.dispatch(payload?.event ?? event, payload?.data);
			} catch (cause) {
				const error = cause instanceof Error ? cause : new Error('Event handler threw a non-Error value', { cause });
				console.error(`Error in event handler for '${eventName}':`, error);
			}
		};

		this.#listeners.set(registration, listener);
		this.#target.addEventListener(eventName, listener);

		return registration;
	}

	/**
	 * Removes a listener by its registration handle.
	 * @param registration The handle to remove.
	 * @returns Whether a listener was removed.
	 */
	unregister(registration: EventRegistration): boolean {
		const listener = this.#listeners.get(registration);
		if (!listener) { return false }

		this.#target.removeEventListener(registration.eventName, listener);
		this.#listeners.delete(registration);
		return true;
	}

	/**
	 * Dispatches an event and supplies its associated data to registered callbacks.
	 * @param eventName The registered event name.
	 * @param event The event object supplied to callbacks.
	 * @param data The second callback argument.
	 */
	publish(eventName: string, event: Event, data: unknown): void {
		const dispatchEvent = event.type === eventName && event.eventPhase === Event.NONE ? event : new Event(eventName);
		this.#eventData.set(dispatchEvent, { event, data });
		this.#target.dispatchEvent(dispatchEvent);
		this.#eventData.delete(dispatchEvent);
	}

	/** Removes all listeners from this bus. */
	destroy(): void {
		for (const [ { eventName }, listener ] of this.#listeners) {
			this.#target.removeEventListener(eventName, listener);
		}
		this.#listeners.clear();
	}
}
