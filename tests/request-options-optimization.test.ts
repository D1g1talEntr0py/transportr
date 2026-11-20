import { afterEach, describe, expect, it, vi } from 'vitest';
import { Transportr } from '../src/transportr.js';

const apiBaseUrl = 'https://api.example.test/artists';

function mockJsonFetch(): ReturnType<typeof vi.spyOn> {
	return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
		const url = new URL(String(input));
		const id = url.pathname.split('/').filter(Boolean).at(-1) ?? '1';
		const payload = { id, firstName: 'Test', lastName: 'User' };

		return new Response(JSON.stringify(payload), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});
	});
}

describe('Request Options Performance Optimization', () => {
	afterEach(() => {
		vi.restoreAllMocks();
		Transportr.unregisterAll();
		Transportr.clearHooks();
	});

	it('should create fresh merged request options for each request', async () => {
		const fetchSpy = mockJsonFetch();
		const transportr = new Transportr(apiBaseUrl, {
			headers: { 'X-Custom-Header': 'instance-value' },
			cache: 'no-cache',
			credentials: 'same-origin'
		});

		await transportr.get('/1', { headers: { 'X-Request-Header': 'first' }, searchParams: { page: 1 } });
		await transportr.get('/2', { headers: { 'X-Request-Header': 'second' }, searchParams: { page: 2 } });

		const firstRequest = fetchSpy.mock.calls[0]!;
		const secondRequest = fetchSpy.mock.calls[1]!;
		const firstHeaders = new Headers(firstRequest[1]?.headers as HeadersInit);
		const secondHeaders = new Headers(secondRequest[1]?.headers as HeadersInit);

		expect(firstHeaders.get('x-custom-header')).toBe('instance-value');
		expect(firstHeaders.get('x-request-header')).toBe('first');
		expect(secondHeaders.get('x-custom-header')).toBe('instance-value');
		expect(secondHeaders.get('x-request-header')).toBe('second');
		expect(new URL(String(firstRequest[0])).searchParams.get('page')).toBe('1');
		expect(new URL(String(secondRequest[0])).searchParams.get('page')).toBe('2');
	});

	it('should correctly override instance options with user options', async () => {
		const fetchSpy = mockJsonFetch();
		const transportr = new Transportr(apiBaseUrl, {
			headers: { 'X-Instance-Header': 'instance' },
			cache: 'no-cache'
		});

		const successHandler = vi.fn();
		const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, (_event: Event, data: any) => {
			successHandler(data);
		});

		try {
			await transportr.get('/1', {
				headers: { 'X-User-Header': 'user' },
				cache: 'force-cache'
			});

			// Give time for events to be processed
			await new Promise(resolve => setTimeout(resolve, 50));

			expect(successHandler).toHaveBeenCalled();
			const configuredOptions = successHandler.mock.calls[0]![0];

			// User options should override instance options
			expect(configuredOptions.cache).toBe('force-cache');

			// Headers should be merged
			expect(configuredOptions.headers.get('X-Instance-Header')).toBe('instance');
			expect(configuredOptions.headers.get('X-User-Header')).toBe('user');
		} finally {
			Transportr.unregister(registration);
			fetchSpy.mockRestore();
		}
	});

	it('should correctly merge headers from instance, user, and method options', async () => {
		const fetchSpy = mockJsonFetch();
		const transportr = new Transportr(apiBaseUrl, {
			headers: { 'X-Instance': 'instance-value' }
		});

		const successHandler = vi.fn();
		const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, (_event: Event, data: any) => {
			successHandler(data);
		});

		try {
			// Use GET instead of POST to avoid API errors
			await transportr.get('/1', {
				headers: { 'X-User': 'user-value' }
			});

			// Give time for events to be processed
			await new Promise(resolve => setTimeout(resolve, 50));

			expect(successHandler).toHaveBeenCalled();
			const configuredOptions = successHandler.mock.calls[0]![0];

			// All headers should be present
			expect(configuredOptions.headers.get('X-Instance')).toBe('instance-value');
			expect(configuredOptions.headers.get('X-User')).toBe('user-value');
			expect(configuredOptions.headers.get('Accept')).toBeTruthy();
		} finally {
			Transportr.unregister(registration);
			fetchSpy.mockRestore();
		}
	}, 10000);

	it('should maintain correct option precedence: method > user > instance > defaults', async () => {
		const fetchSpy = mockJsonFetch();
		const transportr = new Transportr(apiBaseUrl, {
			cache: 'no-cache',
			credentials: 'include'
		});

		const successHandler = vi.fn();
		const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, (_event: Event, data: any) => {
			successHandler(data);
		});

		try {
			// User options should override instance options
			await transportr.get('/1', {
				cache: 'force-cache'
			});

			// Give time for events to be processed
			await new Promise(resolve => setTimeout(resolve, 50));

			expect(successHandler).toHaveBeenCalled();
			const configuredOptions = successHandler.mock.calls[0]![0];

			// User cache should override instance cache
			expect(configuredOptions.cache).toBe('force-cache');
			// Instance credentials should be preserved
			expect(configuredOptions.credentials).toBe('include');
			// Method should be set correctly
			expect(configuredOptions.method).toBe('GET');
		} finally {
			Transportr.unregister(registration);
			fetchSpy.mockRestore();
		}
	});

	it('should preserve merged options without mutating caller objects', async () => {
		const fetchSpy = mockJsonFetch();
		const instanceHeaders = { 'X-Instance-Header': 'instance' };
		const instanceSearchParams = { instanceParam: 'instance' };
		const transportr = new Transportr(apiBaseUrl, {
			headers: instanceHeaders,
			searchParams: instanceSearchParams
		});
		const requestHeaders = { 'X-User-Header': 'user' };
		const requestSearchParams = { userParam: 'user' };
		const requestOptions = {
			headers: requestHeaders,
			searchParams: requestSearchParams
		};

		await transportr.get('/1', requestOptions);

		expect(requestOptions).toEqual({
			headers: requestHeaders,
			searchParams: requestSearchParams
		});
		expect(instanceHeaders).toEqual({ 'X-Instance-Header': 'instance' });
		expect(requestHeaders).toEqual({ 'X-User-Header': 'user' });

		const configuredRequest = fetchSpy.mock.calls[0]![1] as RequestInit;
		const resolvedHeaders = new Headers(configuredRequest.headers as HeadersInit);
		expect(resolvedHeaders.get('X-Instance-Header')).toBe('instance');
		expect(resolvedHeaders.get('X-User-Header')).toBe('user');

		const requestedUrl = new URL(String(fetchSpy.mock.calls[0]![0]));
		expect(requestedUrl.searchParams.get('instanceParam')).toBe('instance');
		expect(requestedUrl.searchParams.get('userParam')).toBe('user');
		fetchSpy.mockRestore();
	});

	it('should properly handle searchParams merging without deep cloning', async () => {
		const fetchSpy = mockJsonFetch();
		const transportr = new Transportr(apiBaseUrl, {
			searchParams: { instanceParam: 'instance' }
		});

		const successHandler = vi.fn();
		const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, (_event: Event, data: any) => {
			successHandler(data);
		});

		try {
			await transportr.get('/1', {
				searchParams: { userParam: 'user' }
			});

			// Give time for events to be processed
			await new Promise(resolve => setTimeout(resolve, 50));

			expect(successHandler).toHaveBeenCalled();
			const configuredOptions = successHandler.mock.calls[0]![0];

			// Both params should be present
			expect(configuredOptions.searchParams.get('instanceParam')).toBe('instance');
			expect(configuredOptions.searchParams.get('userParam')).toBe('user');
		} finally {
			Transportr.unregister(registration);
			fetchSpy.mockRestore();
		}
	});
});
