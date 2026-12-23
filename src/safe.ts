import type { Result } from './index.js';

/**
 * Settles a promise-like value into a Result tuple instead of throwing.
 * Errors are returned with their identity preserved (an `HttpError` stays an `HttpError`); non-Error rejection values
 * are wrapped in an `Error` whose message is the stringified value.
 *
 * Only the settlement of `promise` itself is captured. Errors raised later, for example while asynchronously
 * iterating a resolved stream, are not caught.
 * @template T The resolved value type.
 * @param promise The promise-like value to settle, such as a request or a selected response decoder.
 * @returns A promise for `[true, value]` on success or `[false, error]` on failure.
 * @example
 * ```typescript
 * const [ ok, result ] = await safe(api.get('/users').json<User[]>());
 * if (ok) { render(result) } else { report(result) }
 * ```
 */
export async function safe<T>(promise: PromiseLike<T>): Promise<Result<T, Error>>  {
	try { return [ true, await promise ] } catch (cause) { return [ false, cause instanceof Error ? cause : new Error(String(cause)) ] }
};
