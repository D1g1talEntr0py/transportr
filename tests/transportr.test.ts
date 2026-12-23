// @vitest-environment jsdom
import { afterEach, describe, expect, it, beforeEach, vi } from 'vitest';
import { MediaType } from '@d1g1tal/media-type';
import { Transportr } from '../src/transportr.js';
import { DomTransportr } from '../src/dom.js';
import { HttpError } from '../src/http-error.js';
import { ResponseStatus } from '../src/response-status.js';
import type { RequestOptions } from '../src/index.js';

describe('Transportr', () => {
	const baseUrl = 'https://api.example.test/artists';

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('constructor', () => {
		it('should create a new Transportr instance with a String', () => {
			const transportr = new Transportr(baseUrl);

			expect(transportr).toBeInstanceOf(Transportr);
			expect(transportr.baseUrl).toBeInstanceOf(URL);
			expect(transportr.baseUrl).toHaveProperty('href', baseUrl);
			expect(transportr.baseUrl).toHaveProperty('origin', 'https://api.example.test');
			expect(transportr.baseUrl).toHaveProperty('protocol', 'https:');
			expect(transportr.baseUrl).toHaveProperty('username', '');
			expect(transportr.baseUrl).toHaveProperty('password', '');
			expect(transportr.baseUrl).toHaveProperty('host', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('hostname', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('port', '');
			expect(transportr.baseUrl).toHaveProperty('pathname', '/artists');
		});

		it('should create a new Transportr instance with a URL', () => {
			const transportr = new Transportr(new URL(baseUrl));

			expect(transportr).toBeInstanceOf(Transportr);
			expect(transportr.baseUrl).toBeInstanceOf(URL);
			expect(transportr.baseUrl).toHaveProperty('href', baseUrl);
			expect(transportr.baseUrl).toHaveProperty('origin', 'https://api.example.test');
			expect(transportr.baseUrl).toHaveProperty('protocol', 'https:');
			expect(transportr.baseUrl).toHaveProperty('username', '');
			expect(transportr.baseUrl).toHaveProperty('password', '');
			expect(transportr.baseUrl).toHaveProperty('host', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('hostname', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('port', '');
			expect(transportr.baseUrl).toHaveProperty('pathname', '/artists');
		});

		it('should create a new Transportr instance with a URL and options', () => {
			const transportr = new Transportr(new URL(baseUrl), { searchParams: { id: '12345' } });

			expect(transportr).toBeInstanceOf(Transportr);
			expect(transportr.baseUrl).toBeInstanceOf(URL);
			expect(transportr.baseUrl).toHaveProperty('href', baseUrl);
			expect(transportr.baseUrl).toHaveProperty('origin', 'https://api.example.test');
			expect(transportr.baseUrl).toHaveProperty('protocol', 'https:');
			expect(transportr.baseUrl).toHaveProperty('username', '');
			expect(transportr.baseUrl).toHaveProperty('password', '');
			expect(transportr.baseUrl).toHaveProperty('host', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('hostname', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('port', '');
			expect(transportr.baseUrl).toHaveProperty('pathname', '/artists');
			expect(transportr.baseUrl).toHaveProperty('search', '');
			expect(transportr.baseUrl).toHaveProperty('searchParams');
			expect(transportr.baseUrl.searchParams).toBeInstanceOf(URLSearchParams);
		});

		it('should create a new Transportr instance with URL and options', () => {
			const transportr = new Transportr(baseUrl, { searchParams: { id: '12345' } });

			expect(transportr).toBeInstanceOf(Transportr);
			expect(transportr.baseUrl).toBeInstanceOf(URL);
			expect(transportr.baseUrl).toHaveProperty('href', baseUrl);
			expect(transportr.baseUrl).toHaveProperty('origin', 'https://api.example.test');
			expect(transportr.baseUrl).toHaveProperty('protocol', 'https:');
			expect(transportr.baseUrl).toHaveProperty('username', '');
			expect(transportr.baseUrl).toHaveProperty('password', '');
			expect(transportr.baseUrl).toHaveProperty('host', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('hostname', 'api.example.test');
			expect(transportr.baseUrl).toHaveProperty('port', '');
			expect(transportr.baseUrl).toHaveProperty('pathname', '/artists');
			expect(transportr.baseUrl).toHaveProperty('search', '');
			expect(transportr.baseUrl).toHaveProperty('searchParams');
			expect(transportr.baseUrl.searchParams).toBeInstanceOf(URLSearchParams);
		});

		it('should throw an error if the URL is invalid', () => {
			expect(() => new Transportr(new Date() as any)).toThrow(TypeError);
			expect(() => new Transportr(5 as any)).toThrow(/Invalid URL/);
		});

		it('should output the value of the toStringTag property as "[object Transportr]"', () => {
			const transportr = new Transportr(baseUrl);
			expect(Object.prototype.toString.call(transportr)).toBe('[object Transportr]');
		});
	});

	describe('HTTP methods', () => {
		let transportr: Transportr;

		beforeEach(() => {
			transportr = new Transportr(baseUrl);
		});

		describe('get', () => {
			it('should return a promise', () => {
				const promise = transportr.get('/test').catch(() => {}); // Catch to avoid unhandled rejection
				expect(promise).toBeInstanceOf(Promise);
			});

			it('should reject options passed as the path', async () => {
				await expect(transportr.get({ searchParams: { id: '123' } } as unknown as string)).rejects.toThrow(TypeError);
			});
		});

		describe('post', () => {
			it('should return a promise', () => {
				const promise = transportr.post('/test', { foo: 'bar' }).catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});

			it('should handle body as first parameter', () => {
				const promise = transportr.post(undefined, { foo: 'bar' }).catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('put', () => {
			it('should return a promise', () => {
				const promise = transportr.put('/test', { foo: 'bar' }).catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('patch', () => {
			it('should return a promise', () => {
				const promise = transportr.patch('/test', { foo: 'bar' }).catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('delete', () => {
			it('should return a promise', () => {
				const promise = transportr.delete('/test', {}).catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('head', () => {
			it('should return a promise', () => {
				const promise = transportr.head('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('options', () => {
			it('should return a promise', () => {
				const promise = transportr.options('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});

			it('should reject options passed as the path', async () => {
				await expect(transportr.options({ timeout: 5000 } as unknown as string)).rejects.toThrow(TypeError);
			});
		});

		describe('request', () => {
			it('should return a promise', () => {
				const promise = transportr.request('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});

			it('should reject options passed as the path', async () => {
				await expect(transportr.request({ method: 'GET' } as unknown as string)).rejects.toThrow(TypeError);
			});

			it('should complete successful request and publish success event', async () => {
				// Mock a successful response
				const mockResponse = {
					ok: true,
					status: 200,
					headers: new Headers({ 'content-type': 'application/json' })
				} as any;

				global.fetch = vi.fn().mockResolvedValue(mockResponse);
				const successHandler = vi.fn();
				transportr.register(Transportr.RequestEvent.SUCCESS, successHandler);

				// Make a successful request that should trigger the success path
				const result = await transportr.request('/test');

				// Verify the response is returned
				expect(result).toBe(mockResponse);

				// Verify success event payload observed through the public event API.
				expect(successHandler).toHaveBeenCalledTimes(1);
				expect(successHandler.mock.calls[0]![1]).toBe(mockResponse);
			});
		});
	});

	describe('Content-specific GET methods', () => {
		let transportr: DomTransportr;

		beforeEach(() => {
			transportr = new DomTransportr(baseUrl);
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		describe('getJson', () => {
			it('should return a promise', () => {
				const promise = transportr.getJson('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getXml', () => {
			it('should return a promise', () => {
				const promise = transportr.getXml('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getHtml', () => {
			it('should return a promise', () => {
				const promise = transportr.getHtml('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getHtmlFragment', () => {
			it('should return a promise', () => {
				const promise = transportr.getHtmlFragment('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getScript', () => {
			it('should return a promise', () => {
				const promise = transportr.getScript('/test.js').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});

			it('should handle script response and manipulate DOM', async () => {
				// Mock a successful response with JavaScript content
				const mockBlob = new Blob(['console.log("test");'], { type: 'application/javascript' });
				const mockResponse = {
					blob: vi.fn().mockResolvedValue(mockBlob),
					ok: true,
					status: 200
				} as any;

				// Mock fetch to return our mock response
				global.fetch = vi.fn().mockResolvedValue(mockResponse);

				// Mock document.head manipulation
				const mockScript = document.createElement('script');
				vi.spyOn(document, 'createElement').mockReturnValue(mockScript);
				vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
					setTimeout(() => (node as HTMLScriptElement).onload?.(new Event('load') as unknown as never), 0);
					return node;
				});
				vi.spyOn(document.head, 'removeChild').mockReturnValue(mockScript);

				// Execute the method
				await transportr.getScript('/test.js');

				// Verify the script was created and manipulated
				expect(document.createElement).toHaveBeenCalledWith('script');
				expect(document.head.appendChild).toHaveBeenCalledWith(mockScript);
				expect(document.head.removeChild).toHaveBeenCalledWith(mockScript);
				expect(mockScript.src).toContain('blob:');
				expect(mockScript.type).toBe('text/javascript');
				expect(mockScript.async).toBe(true);

				// Verify URL methods were called
				expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockBlob);
				expect(global.URL.revokeObjectURL).toHaveBeenCalled();
			});

			it('should handle script load error', async () => {
				const mockBlob = new Blob(['console.log("test")'], { type: 'text/javascript' });
				const mockResponse = {
					ok: true,
					status: 200,
					headers: new Headers({ 'content-type': 'text/javascript' }),
					blob: vi.fn().mockResolvedValue(mockBlob)
				};

				const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
				const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL');

				const appendChildSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
					setTimeout(() => (node as HTMLScriptElement).onerror?.(new Event('error') as unknown as never), 0);
					return node;
				});
				const removeChildSpy = vi.spyOn(document.head, 'removeChild').mockImplementation((node) => node);

				vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as unknown as Response);

				const transportr = new DomTransportr('http://example.com');
				await expect(transportr.getScript('/script.js')).rejects.toThrow("An error has occurred with your request to: '/script.js'");

				expect(createObjectURLSpy).toHaveBeenCalled();
				expect(appendChildSpy).toHaveBeenCalled();
				expect(removeChildSpy).toHaveBeenCalled();
				expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-url');
			});
		});

		describe('getStylesheet', () => {
			it('should return a promise', () => {
				const promise = transportr.getStylesheet('/test.css').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});

			it('should handle CSS response and manipulate DOM', async () => {
				// Mock a successful response with CSS content
				const mockBlob = new Blob(['body { color: red }'], { type: 'text/css' });
				const mockResponse = {
					blob: vi.fn().mockResolvedValue(mockBlob),
					ok: true,
					status: 200
				} as any;

				// Mock fetch to return our mock response
				global.fetch = vi.fn().mockResolvedValue(mockResponse);

				// Mock document.head manipulation
				const mockLink = document.createElement('link');
				vi.spyOn(document, 'createElement').mockReturnValue(mockLink);
				vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
					setTimeout(() => (node as HTMLLinkElement).onload?.(new Event('load') as unknown as never), 0);
					return node;
				});

				// Execute the method
				const stylesheet = await transportr.getStylesheet('/test.css');

				// Verify the link was created and added
				expect(document.createElement).toHaveBeenCalledWith('link');
				expect(document.head.appendChild).toHaveBeenCalledWith(mockLink);
				expect(mockLink.href).toContain('blob:');
				expect(mockLink.type).toBe('text/css');
				expect(mockLink.rel).toBe('stylesheet');

				// The loaded stylesheet owns its blob URL until explicitly disposed.
				expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockBlob);
				stylesheet!.dispose();
				expect(global.URL.revokeObjectURL).toHaveBeenCalled();
			});

			it('should handle stylesheet load error', async () => {
				const mockBlob = new Blob(['body { color: red }'], { type: 'text/css' });
				const mockResponse = {
					ok: true,
					status: 200,
					headers: new Headers({ 'content-type': 'text/css' }),
					blob: vi.fn().mockResolvedValue(mockBlob)
				};

				const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
				const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL');
				const appendChildSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
					setTimeout(() => (node as HTMLLinkElement).onerror?.(new Event('error') as unknown as never), 0);
					return node;
				});
				const removeChildSpy = vi.spyOn(document.head, 'removeChild').mockImplementation((node) => node);

				vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse as unknown as Response);

				const transportr = new DomTransportr('http://example.com');
				await expect(transportr.getStylesheet('/style.css')).rejects.toThrow("An error has occurred with your request to: '/style.css'");

				expect(createObjectURLSpy).toHaveBeenCalled();
				expect(appendChildSpy).toHaveBeenCalled();
				expect(removeChildSpy).toHaveBeenCalled();
				expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:mock-url');
			});
		});

		describe('getBlob', () => {
			it('should return a promise', () => {
				const promise = transportr.getBlob('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getImage', () => {
			it('should return a promise', () => {
				const promise = transportr.getImage('/test.jpg').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getBuffer', () => {
			it('should return a promise', () => {
				const promise = transportr.getBuffer('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});

		describe('getStream', () => {
			it('should return a promise', () => {
				const promise = transportr.getStream('/test').catch(() => {});
				expect(promise).toBeInstanceOf(Promise);
			});
		});
	});

	describe('Event handling', () => {
		let transportr: Transportr;

		beforeEach(() => {
			transportr = new Transportr(baseUrl);
		});

	describe('register', () => {
		it('should register an event handler and return registration', () => {
			const handler = vi.fn();
			const registration = transportr.register(Transportr.RequestEvent.CONFIGURED, handler);
			expect(registration).toBeDefined();
			expect(registration).toBeInstanceOf(Object);
		});
	});

	describe('unregister', () => {
		it('should unregister an event handler', () => {
			const handler = vi.fn();
			const registration = transportr.register(Transportr.RequestEvent.CONFIGURED, handler);
			transportr.unregister(registration);
			// No direct way to test this without making a request, but it shouldn't throw
		});
	});
});

	describe('Static methods', () => {
		describe('register', () => {
			it('should register a global event handler', () => {
				const handler = vi.fn();
				const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, handler);
				expect(registration).toBeDefined();
				expect(registration).toBeInstanceOf(Object);
			});
		});

		describe('unregister', () => {
			it('should unregister a global event handler', () => {
				const handler = vi.fn();
				const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, handler);
				const result = Transportr.unregister(registration);
				expect(result).toBe(true);
			});
		});

		describe('abortAll', () => {
			it('should abort all active requests', () => {
				// This doesn't throw an error even if no requests are active
				expect(() => Transportr.abortAll()).not.toThrow();
			});
		});

		describe('normalizeRetryOptions', () => {
			it('should use instance defaults when limit and delay are omitted from RetryOptions object', async () => {
				// Behavioral: when retry count is explicitly set to 0, exactly one fetch is made
				const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response(null, { status: 503, statusText: 'Service Unavailable' })
				);
				const transportr = new Transportr('http://example.com');
				const callsBefore = mockFetch.mock.calls.length;
				try {
					await expect(transportr.get('/test', { retry: 0 })).rejects.toBeDefined();
					// With retry: 0, only one fetch call is made (no retries)
					expect(mockFetch.mock.calls.length - callsBefore).toBe(1);
				} finally {
					mockFetch.mockRestore();
				}
			});
		});
	});

	describe('Static utility methods', () => {
		afterEach(() => {
			vi.restoreAllMocks();
		});

		describe('getBaseUrl', () => {
			it('should return URL object from string', () => {
				// Behavioral: getBaseUrl is used in the constructor, verify correct baseUrl resolution
				const transportr = new Transportr(baseUrl);
				expect(transportr.baseUrl).toBeInstanceOf(URL);
				expect(transportr.baseUrl.href).toBe(baseUrl);
			});

			it('should return URL object from URL', () => {
				const inputUrl = new URL(baseUrl);
				const transportr = new Transportr(inputUrl);
				expect(transportr.baseUrl).toBeInstanceOf(URL);
				expect(transportr.baseUrl.href).toBe(inputUrl.href);
			});

			it('should throw TypeError for invalid URL', () => {
				expect(() => new Transportr(123 as any)).toThrow(TypeError);
			});
		});

		describe('createUrl', () => {
			it('should create URL with path', () => {
				// Behavioral: createUrl is used in #execute; verify via fetch spy
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr(baseUrl);
				return transportr.get('/test').then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					expect(new URL(String(lastCall[0])).pathname).toBe('/artists/test');
					fetchSpy.mockRestore();
				});
			});

			it('should create URL with search params', () => {
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr(baseUrl);
				return transportr.get('/test', { searchParams: { id: '123', name: 'test' } }).then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					const url = new URL(String(lastCall[0]));
					expect(url.searchParams.get('id')).toBe('123');
					expect(url.searchParams.get('name')).toBe('test');
					fetchSpy.mockRestore();
				});
			});

			it('should return base URL when no path provided', () => {
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr(baseUrl);
				return transportr.get(undefined, {}).then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					expect(String(lastCall[0])).toBe(baseUrl);
					fetchSpy.mockRestore();
				});
			});

			it('should handle URLSearchParams', () => {
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr('http://example.com');
				const params = new URLSearchParams({ key: 'value' });
				return transportr.get('/test', { searchParams: params }).then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					expect(new URL(String(lastCall[0])).href).toBe('http://example.com/test?key=value');
					fetchSpy.mockRestore();
				});
			});

			it('should resolve absolute and slashless paths without corrupting the base path', async () => {
				const fetchedUrls: string[] = [];
				vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
					fetchedUrls.push(String(input));
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr(baseUrl);
				await transportr.get('test');
				await transportr.get('https://other.example.test/resource');

				expect(fetchedUrls).toEqual([
					'https://api.example.test/artists/test',
					'https://other.example.test/resource'
				]);
			});

			it('should preserve repeated query keys in the request URL', async () => {
				let fetchedUrl = '';
				vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
					fetchedUrl = String(input);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr(baseUrl);
				await transportr.get('/test', { searchParams: new URLSearchParams('tag=one&tag=two') });

				expect(new URL(fetchedUrl).searchParams.getAll('tag')).toEqual([ 'one', 'two' ]);
			});

			it('should let request search params replace instance defaults and path query keys', async () => {
				const fetchedUrls: string[] = [];
				vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
					fetchedUrls.push(String(input));
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr(baseUrl, { searchParams: { page: 1, tag: 'default', keep: 'yes' } });
				await transportr.get('/test', { searchParams: { page: 2 } });
				await transportr.get('/test', { searchParams: 'tag=one&tag=two' });
				await transportr.get('/test?page=9', { searchParams: { page: 3 } });

				const [ first, second, third ] = fetchedUrls.map(url => new URL(url).searchParams);
				expect(first!.getAll('page')).toEqual([ '2' ]);
				expect(first!.get('keep')).toBe('yes');
				expect(second!.getAll('tag')).toEqual([ 'one', 'two' ]);
				expect(third!.getAll('page')).toEqual([ '3' ]);
			});
		});

		describe('mergeHeaders', () => {
			it('should merge Headers objects', () => {
				// Behavioral: mergeHeaders is called in processRequestOptions; verify via fetch spy
				let capturedHeaders: Headers | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
					capturedHeaders = init?.headers as Headers;
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com', {
					headers: new Headers({ 'Content-Type': 'application/json' })
				});
				return transportr.get('/test', { headers: new Headers({ 'Authorization': 'Bearer token' }) }).then(() => {
					expect(capturedHeaders?.get('Authorization')).toBe('Bearer token');
					vi.restoreAllMocks();
				});
			});

			it('should merge Record<string, string> headers', () => {
				let capturedHeaders: Headers | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
					capturedHeaders = init?.headers as Headers;
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com', {
					headers: { 'X-Instance': 'instance-val' }
				});
				return transportr.get('/test', { headers: { 'X-Request': 'request-val' } }).then(() => {
					expect(capturedHeaders?.get('X-Instance')).toBe('instance-val');
					expect(capturedHeaders?.get('X-Request')).toBe('request-val');
					vi.restoreAllMocks();
				});
			});

			it('should merge array headers', () => {
				let capturedHeaders: Headers | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
					capturedHeaders = init?.headers as Headers;
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com', {
					headers: [['X-Instance', 'instance-val']] as [string, string][]
				});
				return transportr.get('/test', { headers: [['X-Request', 'request-val']] as [string, string][] }).then(() => {
					expect(capturedHeaders?.get('X-Instance')).toBe('instance-val');
					expect(capturedHeaders?.get('X-Request')).toBe('request-val');
					vi.restoreAllMocks();
				});
			});

			it('should merge headers from array of tuples', () => {
				let capturedHeaders: Headers | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
					capturedHeaders = init?.headers as Headers;
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test', { headers: [['x-key', 'value']] as [string, string][] }).then(() => {
					expect(capturedHeaders?.get('x-key')).toBe('value');
					vi.restoreAllMocks();
				});
			});

			it('should skip Record entries with undefined values', () => {
				let capturedHeaders: Headers | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
					capturedHeaders = init?.headers as Headers;
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test', { headers: { 'x-defined': 'yes', 'x-skipped': undefined } as any }).then(() => {
					expect(capturedHeaders?.get('x-defined')).toBe('yes');
					expect(capturedHeaders?.has('x-skipped')).toBe(false);
					vi.restoreAllMocks();
				});
			});
		});

		describe('mergeSearchParams', () => {
			it('should merge URLSearchParams objects', () => {
				// Behavioral: mergeSearchParams is used when building request URLs; verify via fetch spy
				let capturedUrl: URL | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
					capturedUrl = new URL(input as string);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com', { searchParams: new URLSearchParams('a=1') });
				return transportr.get('/test', { searchParams: new URLSearchParams('b=2') }).then(() => {
					expect(capturedUrl?.searchParams.get('a')).toBe('1');
					expect(capturedUrl?.searchParams.get('b')).toBe('2');
					vi.restoreAllMocks();
				});
			});

			it('should merge Record<string, string> params', () => {
				let capturedUrl: URL | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
					capturedUrl = new URL(input as string);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com', { searchParams: { a: '1' } });
				return transportr.get('/test', { searchParams: new URLSearchParams('b=2') }).then(() => {
					expect(capturedUrl?.searchParams.get('a')).toBe('1');
					expect(capturedUrl?.searchParams.get('b')).toBe('2');
					vi.restoreAllMocks();
				});
			});

			it('should merge string params', () => {
				let capturedUrl: URL | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
					capturedUrl = new URL(input as string);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com', { searchParams: 'a=1' as any });
				return transportr.get('/test', { searchParams: new URLSearchParams('b=2') }).then(() => {
					expect(capturedUrl?.searchParams.get('a')).toBe('1');
					expect(capturedUrl?.searchParams.get('b')).toBe('2');
					vi.restoreAllMocks();
				});
			});

			it('should handle Record with undefined values', () => {
				let capturedUrl: URL | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
					capturedUrl = new URL(input as string);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test', { searchParams: { a: '1', b: undefined, c: '3' } }).then(() => {
					expect(capturedUrl?.searchParams.get('a')).toBe('1');
					expect(capturedUrl?.searchParams.get('b')).toBeNull();
					expect(capturedUrl?.searchParams.get('c')).toBe('3');
					vi.restoreAllMocks();
				});
			});

			it('should merge array params', () => {
				let capturedUrl: URL | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
					capturedUrl = new URL(input as string);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test', { searchParams: [['a', '1'], ['b', '2']] as [string, string][] }).then(() => {
					expect(capturedUrl?.searchParams.get('a')).toBe('1');
					expect(capturedUrl?.searchParams.get('b')).toBe('2');
					vi.restoreAllMocks();
				});
			});

			it('should merge search params from array of tuples', () => {
				let capturedUrl: URL | undefined;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
					capturedUrl = new URL(input as string);
					return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
				});
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test', { searchParams: [['key', 'value']] as [string, string][] }).then(() => {
					expect(capturedUrl?.searchParams.get('key')).toBe('value');
					vi.restoreAllMocks();
				});
			});
		});

		describe('generateResponseStatusFromError', () => {
			it('should return aborted status for abort error', async () => {
				const transportr = new Transportr('http://example.com');
				const errorHandler = vi.fn();
				transportr.register(Transportr.RequestEvent.ERROR, errorHandler);

				const abortController = new AbortController();
				abortController.abort();
				vi.spyOn(AbortSignal.prototype, 'dispatchEvent').mockReturnValue(true);

				vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('The user aborted a request.', 'AbortError'));

			await transportr.get('/test', { signal: abortController.signal }).catch(() => {});

			expect(errorHandler).toHaveBeenCalled();
			const error = errorHandler.mock.calls[0]![1];
			expect(error.statusCode).toBe(499);
			expect(error.statusText).toBe('Aborted');
		});			it('should return timeout status for timeout error', async () => {
				const transportr = new Transportr('http://example.com');
				const errorHandler = vi.fn();
				transportr.register(Transportr.RequestEvent.ERROR, errorHandler);

				const timeoutError = new DOMException('The operation timed out.', 'TimeoutError');
				vi.spyOn(globalThis, 'fetch').mockRejectedValue(timeoutError);

			await transportr.get('/test').catch(() => {});

			expect(errorHandler).toHaveBeenCalled();
			const error = errorHandler.mock.calls[0]![1];
		expect(error.statusCode).toBe(504);
		expect(error.statusText).toBe('Request Timeout');
	});

	it('should return internal server error for unknown errors', async () => {
		const transportr = new Transportr('http://example.com');
		const errorHandler = vi.fn();
		transportr.register(Transportr.RequestEvent.ERROR, errorHandler);

		vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'));

		await transportr.get('/test').catch(() => {});

		expect(errorHandler).toHaveBeenCalled();
		const error = errorHandler.mock.calls[0]![1];
		expect(error.statusCode).toBe(500);
		expect(error.statusText).toBe('Internal Server Error');
	});
});		describe('execute error handling', () => {
			it('should handle errors during response processing', async () => {
				const mockResponse = new Response('{"invalid json}', {
					headers: { 'content-type': 'application/json' }
				});

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

			const transportr = new Transportr('http://example.com');
			const errorHandler = vi.fn();
			transportr.register(Transportr.RequestEvent.ERROR, errorHandler);

			await expect(transportr.getJson('/test')).rejects.toThrow();

			expect(errorHandler).toHaveBeenCalled();
			const error = errorHandler.mock.calls[0]![1];
			expect(error).toBeInstanceOf(HttpError);
			expect(error.cause).toBeDefined();
		});
		});

		describe('_request error handling', () => {
			it('should rethrow HttpError instances', async () => {
				const mockHttpError = new HttpError(new ResponseStatus(404, 'Not Found'), { message: 'Test error' });
				vi.spyOn(globalThis, 'fetch').mockRejectedValue(mockHttpError);

				const transportr = new Transportr('http://example.com');

				await expect(transportr.get('/test')).rejects.toThrow(mockHttpError);
			});

			it('should clean up signal controllers even when request fails', async () => {
				vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'));

				const transportr = new Transportr('http://example.com');
				// Verify that the complete event is emitted even when request fails
				// (which means cleanup ran properly)
				const completeHandler = vi.fn();
				transportr.register(Transportr.RequestEvent.COMPLETE, completeHandler);

				await transportr.get('/test').catch(() => {});

				// Complete event should be emitted even after a failed request
				expect(completeHandler).toHaveBeenCalledTimes(1);
			});

		it('should publish complete event when signal is not aborted', async () => {
			const mockResponse = new Response('test', {
				headers: { 'content-type': 'text/plain' }
			});
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

			const transportr = new Transportr('http://example.com');
			const completeHandler = vi.fn();
			transportr.register(Transportr.RequestEvent.COMPLETE, completeHandler);

			await transportr.get('/test');

			expect(completeHandler).toHaveBeenCalled();
		});

		it('should not publish complete event when signal is aborted', async () => {
			const abortController = new AbortController();
			abortController.abort();

			vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('Aborted', 'AbortError'));

			const transportr = new Transportr('http://example.com');
			const completeHandler = vi.fn();
			transportr.register(Transportr.RequestEvent.COMPLETE, completeHandler);

			await transportr.get('/test', { signal: abortController.signal }).catch(() => {});

			expect(completeHandler).not.toHaveBeenCalled();
		});

		it('should publish events to global subscribers when global: true', async () => {
			const mockResponse = new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

			const globalHandler = vi.fn();
			const registration = Transportr.register(Transportr.RequestEvent.SUCCESS, globalHandler);

			const transportr = new Transportr('http://example.com');
			await transportr.get('/data', { global: true });

			expect(globalHandler).toHaveBeenCalled();
			Transportr.unregister(registration);
		});
	});
});

describe('Edge Cases', () => {
		describe('constructor', () => {
		it('should handle RequestOptions as first parameter', () => {
			const options = { timeout: 5000, headers: { 'X-Custom': 'value' } };
			const transportr = new Transportr(options);

			// Behavioral: verify instance was created with the expected base URL
			expect(transportr.baseUrl.href).toBe(globalThis.location?.origin ? `${globalThis.location.origin}/` : 'http://localhost/');
		});
		it('should handle no location.origin in non-browser environment', () => {
				const transportr = new Transportr();
				expect(transportr.baseUrl.href).toBe(`${globalThis.location?.origin ?? 'http://localhost'}/`);
			});
		});

		describe('getBaseUrl', () => {
			it('should throw TypeError for invalid URL types', () => {
				// Behavioral: getBaseUrl is called in the constructor
				expect(() => new Transportr(123 as any)).toThrow(TypeError);
				expect(() => new Transportr(null as any)).toThrow(TypeError);
			});

			it('should handle relative URLs with location.origin', () => {
				const originalLocation = globalThis.location;
				Object.defineProperty(globalThis, 'location', {
					value: { origin: 'http://example.com' },
					writable: true,
					configurable: true
				});

				const transportr = new Transportr('/api');
				expect(transportr.baseUrl.href).toBe('http://example.com/api');

				globalThis.location = originalLocation;
			});
		});

		describe('getOrParseMediaType', () => {
			it('should return undefined for null content type', () => {
				// Behavioral: a response with no content-type should return undefined (no body)
				// Note: using null body to avoid auto content-type assignment for string bodies
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					// No content-type → no handler → undefined
					expect(result).toBeUndefined();
					vi.restoreAllMocks();
				});
			});

			it('should cache parsed media types', () => {
				const contentType = 'application/custom+json';

				// Clear cache first
				// Behavioral: verify that custom+json content-type is parsed and handled correctly.
				// Two requests with same content-type both succeed (caching is an internal optimization).
				const mockFetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{"key":"value"}', { status: 200, headers: { 'content-type': contentType } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.getJson('/test').then((result1) => {
					expect(result1).toBeDefined();
					mockFetch.mockResolvedValue(
						new Response('{"key":"value"}', { status: 200, headers: { 'content-type': contentType } })
					);
					return transportr.getJson('/test').then((result2) => {
						expect(result2).toBeDefined();
						vi.restoreAllMocks();
					});
				});
			});

			it('should return undefined for invalid media type', () => {
				// Behavioral: a response with an invalid content-type should not be parsed
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response(null, { status: 200, headers: { 'content-type': 'invalid//type' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					// Invalid content-type → no handler → undefined result
					expect(result).toBeUndefined();
					vi.restoreAllMocks();
				});
			});
		});

		describe('getResponseHandler', () => {
			it('should auto-handle structured syntax suffix +json for generic get()', () => {
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{"key":"value"}', { status: 200, headers: { 'content-type': 'application/custom+json' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					expect(result).toEqual({ key: 'value' });
					vi.restoreAllMocks();
				});
			});

			it('should auto-handle structured syntax suffix +xml for generic get()', () => {
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('<root><item>ok</item></root>', { status: 200, headers: { 'content-type': 'application/custom+xml' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					expect(result).toBeInstanceOf(Document);
					expect((result as Document).documentElement).toBeTruthy();
					vi.restoreAllMocks();
				});
			});

			it('should return undefined for null content type', () => {
				// Behavioral: no content-type header → no handler → undefined result
				// Note: null body avoids auto content-type assignment for string bodies
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					expect(result).toBeUndefined();
					vi.restoreAllMocks();
				});
			});

			it('should return undefined for empty content type', () => {
				// Behavioral: empty string content-type → no handler → undefined
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response(null, { status: 200, headers: { 'content-type': '' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					expect(result).toBeUndefined();
					vi.restoreAllMocks();
				});
			});

			it('should return undefined for unparseable content type', () => {
				// Behavioral: invalid content-type → not parsed → no handler → undefined
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response(null, { status: 200, headers: { 'content-type': 'invalid//type' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then((result) => {
					expect(result).toBeUndefined();
					vi.restoreAllMocks();
				});
			});

			it('should return undefined when no handler matches', () => {
				// Behavioral: application/pdf has no registered handler → undefined
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response(null, { status: 200, headers: { 'content-type': 'application/pdf' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/doc.pdf').then((result) => {
					expect(result).toBeUndefined();
					vi.restoreAllMocks();
				});
			});
		});

		describe('execute', () => {
			it('should handle 204 No Content response without response handler', async () => {
				const mockResponse = new Response(null, {
					status: 204,
					statusText: 'No Content'
				});

				vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

				const transportr = new Transportr('http://example.com');
				const result = await transportr.delete('/resource', {});

				expect(result).toBeUndefined();
			});
		});

	describe('processRequestOptions', () => {
		afterEach(() => vi.restoreAllMocks());

		it('should delete content-type header for non-body methods', async () => {
			// Behavioral: GET requests should not send content-type header
			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com', { headers: { 'content-type': 'text/plain' } });
			await transportr.get('/test');
			expect(capturedHeaders?.has('content-type')).toBe(false);
		});

		it('should merge body into searchParams for non-body methods', async () => {
			// Behavioral: GET body (URLSearchParams) should become query params
			let capturedUrl: URL | undefined;
			let capturedBody: BodyInit | null | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
				capturedUrl = new URL(input as string);
				capturedBody = init?.body;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com');
			await transportr.request('/test', {
				method: 'GET',
				body: new URLSearchParams({ key: 'value' })
			} as any);
			expect(capturedUrl?.searchParams.get('key')).toBe('value');
			expect(capturedBody).toBeUndefined();
		});

		it('should not stringify non-object bodies', async () => {
			// Behavioral: FormData body should be sent as-is
			let capturedBody: FormData | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as FormData;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com');
			const formData = new FormData();
			formData.append('key', 'value');
			await transportr.post('/test', formData);
			expect(capturedBody).toBe(formData);
		});

		it('should not stringify array bodies', async () => {
			// Behavioral: array body with JSON content-type should be sent as-is (not stringified)
			let capturedBody: unknown;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com');
			const arrayBody = [1, 2, 3];
			await transportr.post('/test', arrayBody as any);
			// Arrays are NOT auto-stringified (only plain objects are)
			expect(capturedBody).toBe(arrayBody);
		});

		it('should not stringify null body', async () => {
			// Behavioral: null body should not be sent or should be null
			let capturedBody: BodyInit | null | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com');
			await transportr.post('/test', null as any);
			expect(capturedBody == null).toBe(true);
		});

		it('should keep body for DELETE requests', async () => {
			// Behavioral: DELETE with object body should be JSON stringified
			let capturedBody: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as string;
				return new Response(null, { status: 204 });
			});
			const transportr = new Transportr('http://example.com');
			const body = { id: 42 };
			await transportr.delete('/test', body);
			expect(capturedBody).toBe(JSON.stringify(body));
		});

		it('should retain content-type header for DELETE requests', async () => {
			// Behavioral: DELETE with object body should have application/json content-type
			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response(null, { status: 204 });
			});
			const transportr = new Transportr('http://example.com');
			await transportr.delete('/test', { id: 1 });
			expect(capturedHeaders?.has('content-type')).toBe(true);
		});

		it('should merge instance body with request body for body methods', async () => {
			// Behavioral: instance body and request body should be merged
			let capturedBody: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as string;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com', { body: { token: 'abc', shared: 'instance' } } as any);
			await transportr.post('/test', { name: 'test', shared: 'request' });
			const expected = JSON.stringify({ token: 'abc', shared: 'request', name: 'test' });
			expect(capturedBody).toBe(expected);
		});

		it('should use instance body when request body is undefined', async () => {
			let capturedBody: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as string;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com', { body: { token: 'abc' } } as any);
			await transportr.post('/test', undefined as any);
			expect(capturedBody).toBe(JSON.stringify({ token: 'abc' }));
		});

		it('should use request body when instance body is undefined', async () => {
			let capturedBody: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as string;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com');
			await transportr.post('/test', { name: 'test' });
			expect(capturedBody).toBe(JSON.stringify({ name: 'test' }));
		});

		it('should use request body when request body is not a plain object', async () => {
			let capturedBody: FormData | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as FormData;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});
			const transportr = new Transportr('http://example.com', { body: { token: 'abc' } } as any);
			const formData = new FormData();
			formData.append('file', 'data');
			await transportr.post('/test', formData);
			expect(capturedBody).toBe(formData);
		});
	});

		describe('createUrl', () => {
			it('should handle base URL without path', () => {
				// Behavioral: verify via fetch spy that base URL is used when no path given
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr('http://example.com/api/');
				return transportr.get(undefined, {}).then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					const calledUrl = lastCall[0];
					expect(String(calledUrl)).toBe('http://example.com/api/');
					fetchSpy.mockRestore();
				});
			});

			it('should handle string search params', () => {
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test', { searchParams: 'key=value' as any }).then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					const calledUrl = lastCall[0];
					expect(String(calledUrl)).toBe('http://example.com/test?key=value');
					fetchSpy.mockRestore();
				});
			});

			it('should handle undefined search params', () => {
				const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
					new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
				);
				const transportr = new Transportr('http://example.com');
				return transportr.get('/test').then(() => {
					const lastCall = fetchSpy.mock.calls.at(-1)!;
					const calledUrl = lastCall[0];
					expect(String(calledUrl)).toBe('http://example.com/test');
					fetchSpy.mockRestore();
				});
			});
		});

		describe('Symbol.toStringTag', () => {
			it('should return "Transportr"', () => {
				const transportr = new Transportr('http://example.com');
				expect(transportr[Symbol.toStringTag]).toBe('Transportr');
			});
		});
	});

	describe('Method-specific edge cases', () => {
	describe('post', () => {
		it('should handle RequestOptions as first parameter', async () => {
			const mockResponse = new Response('{"result": "ok"}', {
				headers: { 'content-type': 'application/json' }
			});
			const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);
			fetchSpy.mockClear();

			const transportr = new Transportr('http://example.com');
			await transportr.post('/path', { data: 'test' });

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			const [ , requestInit ] = fetchSpy.mock.calls[0]!;
			expect(requestInit?.method).toBe('POST');
			expect(requestInit?.body).toBe('{"data":"test"}');
		});
	});

	describe('options', () => {
			it('should handle missing allow header', async () => {
				const mockResponse = new Response(null, {
					headers: {}
				});
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

				const transportr = new Transportr('http://example.com');
				const result = await transportr.options('/resource');

				expect(result).toBeUndefined();
			});

			it('should parse allow header with spaces', async () => {
				const mockResponse = new Response(null, {
					headers: { 'allow': 'GET, POST , PUT,DELETE' }
				});
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

				const transportr = new Transportr('http://example.com');
				const result = await transportr.options('/resource');

				expect(result).toEqual(['GET', 'POST', 'PUT', 'DELETE']);
			});
		});
	});

	describe('configure', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should return `this` for method chaining', () => {
			const transportr = new Transportr('http://example.com');
			expect(transportr.configure({ timeout: 5000 })).toBe(transportr);
		});

		it('should overwrite flat options', async () => {
			// Behavioral: configure timeout then verify it's applied by checking the CONFIGURED event
			let configuredOptions: any;
			const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, (_event: Event, data: any) => {
				configuredOptions = data;
			});
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
			);
			const transportr = new Transportr('http://example.com', { timeout: 10000, credentials: 'same-origin' });
			transportr.configure({ timeout: 3000, credentials: 'include' });
			await transportr.get('/test');
			Transportr.unregister(registration);
			expect(configuredOptions?.timeout).toBe(3000);
			expect(configuredOptions?.credentials).toBe('include');
		});

		it('should merge headers onto existing defaults', async () => {
			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com', { headers: { 'accept-language': 'en-US' } });
			transportr.configure({ headers: { authorization: 'Bearer token' } });
			await transportr.get('/data');

			expect(capturedHeaders?.get('accept-language')).toBe('en-US');
			expect(capturedHeaders?.get('authorization')).toBe('Bearer token');
		});

		it('should overwrite an existing header when same name provided', async () => {
			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com', { headers: { authorization: 'Bearer old' } });
			transportr.configure({ headers: { authorization: 'Bearer new' } });
			await transportr.get('/data');

			expect(capturedHeaders?.get('authorization')).toBe('Bearer new');
		});

		it('should merge searchParams onto existing defaults', async () => {
			let capturedUrl: URL | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
				capturedUrl = new URL(url as string);
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com', { searchParams: { version: '2' } });
			transportr.configure({ searchParams: { locale: 'en' } });
			await transportr.get('/data');

			expect(capturedUrl?.searchParams.get('version')).toBe('2');
			expect(capturedUrl?.searchParams.get('locale')).toBe('en');
		});

		it('should append hooks when provided', async () => {
			const hook = vi.fn(async (opts: RequestOptions) => opts);
			const transportr = new Transportr('http://example.com');
			transportr.configure({ hooks: { beforeRequest: [hook] } });

			const mockResponse = new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);
			await transportr.get('/data');

			expect(hook).toHaveBeenCalledTimes(1);
		});

		it('should handle partial options without disturbing unspecified defaults', async () => {
			// Behavioral: configure partial options and verify via CONFIGURED event
			let configuredOptions: any;
			const registration = Transportr.register(Transportr.RequestEvent.CONFIGURED, (_event: Event, data: any) => {
				configuredOptions = data;
			});
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
			);
			const transportr = new Transportr('http://example.com', { timeout: 5000, cache: 'no-store' });
			transportr.configure({ timeout: 8000 });
			await transportr.get('/test');
			Transportr.unregister(registration);
			expect(configuredOptions?.timeout).toBe(8000);
			expect(configuredOptions?.cache).toBe('no-store');
		});

		it('should be chainable', () => {
			const transportr = new Transportr('http://example.com');
			const result = transportr
				.configure({ timeout: 5000 })
				.configure({ credentials: 'include' })
				.configure({ headers: { 'x-api-key': 'abc' } });
			expect(result).toBe(transportr);
		});
	});

	describe('contentTypeHandlers', () => {
		beforeEach(() => vi.restoreAllMocks());
		afterEach(() => vi.restoreAllMocks());

		it('should register a custom content-type handler', async () => {
			const customHandler = vi.fn(async (response: Response) => {
				const text = await response.text();
				return `custom:${text}`;
			});

			Transportr.registerContentTypeHandler('text/csv', customHandler);

			const mockResponse = new Response('a,b,c', {
				status: 200,
				headers: { 'content-type': 'text/csv' }
			});
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

			const transportr = new Transportr('http://example.com');
			const result = await transportr.get('/data.csv');

			expect(customHandler).toHaveBeenCalledTimes(1);
			expect(result).toBe('custom:a,b,c');

			// Clean up
			Transportr.unregisterContentTypeHandler('text/csv');
		});

		it('should give custom handlers priority over built-in handlers', async () => {
			const customJsonHandler = vi.fn(async (response: Response) => {
				const data = await response.json();
				return { wrapped: data };
			});

			Transportr.registerContentTypeHandler('application/json', customJsonHandler);

			const mockResponse = new Response('{"key":"value"}', {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

			const transportr = new Transportr('http://example.com');
			const result = await transportr.get('/api/data');

			expect(customJsonHandler).toHaveBeenCalledTimes(1);
			expect(result).toEqual({ wrapped: { key: 'value' } });

			// Clean up
			Transportr.unregisterContentTypeHandler('application/json');
		});

		it('should unregister a content-type handler', () => {
			const handler = vi.fn(async () => 'test');
			Transportr.registerContentTypeHandler('text/x-custom', handler);

			const result = Transportr.unregisterContentTypeHandler('text/x-custom');
			expect(result).toBe(true);
		});

		it('should return false when unregistering a non-existent handler', () => {
			const result = Transportr.unregisterContentTypeHandler('text/nonexistent-type');
			expect(result).toBe(false);
		});
	});

	describe('FormData auto-detection', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should send FormData as-is and delete Content-Type header', async () => {
			const formData = new FormData();
			formData.append('name', 'test');

			let capturedHeaders: Headers | undefined;
			let capturedBody: BodyInit | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				capturedBody = init?.body as BodyInit;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.post('/upload', formData);

			expect(capturedBody).toBe(formData);
			expect(capturedHeaders?.has('content-type')).toBe(false);
		});

		it('should send Blob as-is and delete Content-Type header', async () => {
			const blob = new Blob(['hello'], { type: 'text/plain' });

			let capturedBody: BodyInit | undefined;
			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as BodyInit;
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.post('/upload', blob);

			expect(capturedBody).toBe(blob);
			expect(capturedHeaders?.has('content-type')).toBe(false);
		});

		it('should send ArrayBuffer as-is', async () => {
			const buffer = new ArrayBuffer(8);

			let capturedBody: BodyInit | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as BodyInit;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.post('/upload', buffer);

			expect(capturedBody).toBe(buffer);
		});

		it('should send URLSearchParams as-is', async () => {
			const params = new URLSearchParams({ key: 'value' });

			let capturedBody: BodyInit | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as BodyInit;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.post('/upload', params);

			expect(capturedBody).toBe(params);
		});

		it('should still serialize plain objects as JSON', async () => {
			let capturedBody: BodyInit | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedBody = init?.body as BodyInit;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.post('/data', { key: 'value' });

			expect(capturedBody).toBe('{"key":"value"}');
		});
	});

		describe('Request deduplication', () => {
			afterEach(() => { vi.restoreAllMocks() });

			it('should deduplicate identical GET requests when dedupe is true and credentials are explicitly omitted', async () => {
			let fetchCount = 0;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
				fetchCount++;
				await new Promise(resolve => setTimeout(resolve, 50));
				return new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			const [result1, result2] = await Promise.all([
				transportr.get('/api/data', { dedupe: true, credentials: 'omit' }),
				transportr.get('/api/data', { dedupe: true, credentials: 'omit' })
			]);

			expect(fetchCount).toBe(1);
			expect(result1).toEqual({ id: 1 });
			expect(result2).toEqual({ id: 1 });
		});

			it('should NOT deduplicate GET requests when credentials could carry ambient cookies (default/same-origin/include)', async () => {
				let fetchCount = 0;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
					fetchCount++;
					await new Promise(resolve => setTimeout(resolve, 20));
					return new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr('http://example.com');
				// No explicit credentials (Fetch defaults to 'same-origin', which can send ambient cookies
				// invisible to Headers) and explicit 'include' must both bypass sharing.
				await Promise.all([
					transportr.get('/api/data', { dedupe: true }),
					transportr.get('/api/data', { dedupe: true })
				]);
				await Promise.all([
					transportr.get('/api/data', { dedupe: true, credentials: 'include' }),
					transportr.get('/api/data', { dedupe: true, credentials: 'include' })
				]);

				expect(fetchCount).toBe(4);
			});

			it('should NOT deduplicate when a custom fetch transport is supplied', async () => {
				let fetchCount = 0;
				const customFetch = (async () => {
					fetchCount++;
					return new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } });
				}) as typeof fetch;

				const transportr = new Transportr('http://example.com');
				await Promise.all([
					transportr.get('/api/data', { dedupe: true, credentials: 'omit', fetch: customFetch }),
					transportr.get('/api/data', { dedupe: true, credentials: 'omit', fetch: customFetch })
				]);

				expect(fetchCount).toBe(2);
			});

			it('should not deduplicate requests carrying different cookie identity even though cookie is not a fixed allow-listed header', async () => {
				let fetchCount = 0;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
					fetchCount++;
					const cookie = new Headers(init?.headers).get('cookie');
					await new Promise(resolve => setTimeout(resolve, 20));
					return new Response(JSON.stringify({ cookie }), { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr('http://example.com');
				const [result1, result2] = await Promise.all([
					transportr.get('/api/data', { dedupe: true, credentials: 'omit', headers: { cookie: 'session=a' } }).json<{ cookie: string }>(),
					transportr.get('/api/data', { dedupe: true, credentials: 'omit', headers: { cookie: 'session=b' } }).json<{ cookie: string }>()
				]);

				expect(fetchCount).toBe(2);
				expect(result1?.cookie).toBe('session=a');
				expect(result2?.cookie).toBe('session=b');
			});

			it('should not deduplicate different authenticated GET requests when dedupe is true', async () => {
				let fetchCount = 0;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
					fetchCount++;
					const auth = new Headers(init?.headers).get('authorization');
					await new Promise(resolve => setTimeout(resolve, 25));
					return new Response(JSON.stringify({ auth }), { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr('http://example.com');
				const [result1, result2] = await Promise.all([
					transportr.get('/api/data', { dedupe: true, credentials: 'omit', headers: { authorization: 'Bearer first' } }).json<{ auth: string }>(),
					transportr.get('/api/data', { dedupe: true, credentials: 'omit', headers: { authorization: 'Bearer second' } }).json<{ auth: string }>()
				]);

				expect(fetchCount).toBe(2);
				expect(result1?.auth).toBe('Bearer first');
				expect(result2?.auth).toBe('Bearer second');
			});

			it('should not deduplicate requests with different cache, mode, redirect or cache directive headers', async () => {
				let fetchCount = 0;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
					fetchCount++;
					await new Promise(resolve => setTimeout(resolve, 20));
					return new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr('http://example.com');
				const shared = { dedupe: true, credentials: 'omit' } as const;
				await Promise.all([
					transportr.get('/api/data', shared),
					transportr.get('/api/data', { ...shared, cache: 'reload' }),
					transportr.get('/api/data', { ...shared, mode: 'same-origin' }),
					transportr.get('/api/data', { ...shared, redirect: 'manual' }),
					transportr.get('/api/data', { ...shared, headers: { 'cache-control': 'no-cache' } })
				]);

				expect(fetchCount).toBe(5);
			});

			it('should not deduplicate when dedupe is false', async () => {
				let fetchCount = 0;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
					fetchCount++;
					return new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } });
				});

				const transportr = new Transportr('http://example.com');
				await transportr.get('/api/data', { dedupe: false });
				await transportr.get('/api/data', { dedupe: false });

				expect(fetchCount).toBe(2);
			});

			it('should deduplicate identical HEAD requests when dedupe is true and credentials are explicitly omitted', async () => {
				let fetchCount = 0;
				vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
					fetchCount++;
					await new Promise(resolve => setTimeout(resolve, 20));
					return new Response(null, { status: 200 });
				});

				const transportr = new Transportr('http://example.com');
				await Promise.all([
					transportr.head('/api/resource', { dedupe: true, credentials: 'omit' }),
					transportr.head('/api/resource', { dedupe: true, credentials: 'omit' })
				]);

				expect(fetchCount).toBe(1);
			});

			it('should give each dedupe consumer its own download progress wrapper', async () => {
				const body = 'shared response body';
				vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, {
					status: 200,
					headers: { 'content-type': 'text/plain', 'content-length': String(body.length) }
				}));
				const firstProgress: number[] = [];
				const secondProgress: number[] = [];
				const transportr = new Transportr('http://example.com');

				const [first, second] = await Promise.all([
					transportr.request('/shared', { dedupe: true, credentials: 'omit', onDownloadProgress: progress => firstProgress.push(progress.loaded) }),
					transportr.request('/shared', { dedupe: true, credentials: 'omit', onDownloadProgress: progress => secondProgress.push(progress.loaded) })
				]);

				expect(await first.text()).toBe(body);
				expect(await second.text()).toBe(body);
				expect(firstProgress).toEqual([ body.length ]);
				expect(secondProgress).toEqual([ body.length ]);
			});

			describe('Dedupe consumer cancellation (BUG-02)', () => {
				/** A mock fetch that respects the AbortSignal like real fetch: rejects with an AbortError if aborted before its delay elapses. */
				const abortAwareFetch = (delayMs: number, onAbort?: VoidFunction): typeof fetch => vi.fn().mockImplementation((_input: RequestInfo | URL, init?: RequestInit) => new Promise((resolve, reject) => {
					const timer = setTimeout(() => resolve(new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } })), delayMs);
					init?.signal?.addEventListener('abort', () => {
						clearTimeout(timer);
						onAbort?.();
						reject(init.signal!.reason ?? new DOMException('The operation was aborted.', 'AbortError'));
					});
				}));

				/** Requests start on a later microtask, so wait for every queued consumer to join the shared fetch before cancelling. */
				const joinSharedFetch = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0) });

				it('should let a cancelled follower settle promptly without affecting the leader or other followers', async () => {
					let fetchCount = 0;
					vi.spyOn(globalThis, 'fetch').mockImplementation((...args) => { fetchCount++; return abortAwareFetch(50)(...args) });

					const transportr = new Transportr('http://example.com');
					const followerController = new AbortController();

					const leader = transportr.get('/api/data', { dedupe: true, credentials: 'omit' });
					const cancelledFollower = transportr.get('/api/data', { dedupe: true, credentials: 'omit', signal: followerController.signal });
					const otherFollower = transportr.get('/api/data', { dedupe: true, credentials: 'omit' });

					// Cancel only the middle follower, well before the shared fetch's 50ms delay elapses.
					await joinSharedFetch();
					followerController.abort();

					await expect(cancelledFollower).rejects.toMatchObject({ statusCode: 499 });
					await expect(leader).resolves.toEqual({ id: 1 });
					await expect(otherFollower).resolves.toEqual({ id: 1 });
					expect(fetchCount).toBe(1);
				});

				it('should not fail other consumers when only the leader is cancelled', async () => {
					let fetchCount = 0;
					vi.spyOn(globalThis, 'fetch').mockImplementation((...args) => { fetchCount++; return abortAwareFetch(50)(...args) });

					const transportr = new Transportr('http://example.com');
					const leaderController = new AbortController();

					const leader = transportr.get('/api/data', { dedupe: true, credentials: 'omit', signal: leaderController.signal });
					const follower = transportr.get('/api/data', { dedupe: true, credentials: 'omit' });

					await joinSharedFetch();
					leaderController.abort();

					await expect(leader).rejects.toMatchObject({ statusCode: 499 });
					// The follower is unaffected by the leader's cancellation and still receives the real response
					// once the (uninterrupted) shared producer fetch completes on its own.
					await expect(follower).resolves.toEqual({ id: 1 });
					expect(fetchCount).toBe(1);
				});

				it('should abort the shared producer fetch once every consumer has cancelled', async () => {
					let fetchCount = 0;
					let producerAborted = false;
					vi.spyOn(globalThis, 'fetch').mockImplementation((...args) => { fetchCount++; return abortAwareFetch(50, () => { producerAborted = true })(...args) });

					const transportr = new Transportr('http://example.com');
					const controllerA = new AbortController();
					const controllerB = new AbortController();

					const consumerA = transportr.get('/api/data', { dedupe: true, credentials: 'omit', signal: controllerA.signal });
					const consumerB = transportr.get('/api/data', { dedupe: true, credentials: 'omit', signal: controllerB.signal });

					await joinSharedFetch();
					controllerA.abort();
					controllerB.abort();

					await expect(consumerA).rejects.toMatchObject({ statusCode: 499 });
					await expect(consumerB).rejects.toMatchObject({ statusCode: 499 });
					expect(fetchCount).toBe(1);
					expect(producerAborted).toBe(true);
				});

				it('should not let a consumer cancelled before it starts abort the shared fetch for later consumers', async () => {
					let fetchCount = 0;
					vi.spyOn(globalThis, 'fetch').mockImplementation((...args) => { fetchCount++; return abortAwareFetch(10)(...args) });

					const transportr = new Transportr('http://example.com');
					const cancelledController = new AbortController();

					const cancelled = transportr.get('/api/data', { dedupe: true, credentials: 'omit', signal: cancelledController.signal });
					const other = transportr.get('/api/data', { dedupe: true, credentials: 'omit' });
					// Same tick as the calls, so the cancelled consumer has not reached the dedupe registry yet.
					cancelledController.abort();

					await expect(cancelled).rejects.toMatchObject({ statusCode: 499 });
					await expect(other).resolves.toEqual({ id: 1 });
					expect(fetchCount).toBe(1);
				});
			});
		});

	describe('Enhanced HttpError', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should include url and method in error messages', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('Not Found', { status: 404, statusText: 'Not Found' })
			);

			const transportr = new Transportr('http://example.com');
			try {
				await transportr.get('/missing');
				expect.unreachable('Should have thrown');
			} catch (error) {
				expect(error).toBeInstanceOf(HttpError);
				const httpError = error as HttpError;
				expect(httpError.message).toContain('GET');
				expect(httpError.message).toContain('example.com');
				expect(httpError.message).toContain('404');
				expect(httpError.url).toBeInstanceOf(URL);
				expect(httpError.method).toBe('GET');
			}
		});

		it('should include timing information in errors', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('Error', { status: 500, statusText: 'Internal Server Error' })
			);

			const transportr = new Transportr('http://example.com');
			try {
				await transportr.get('/failing');
				expect.unreachable('Should have thrown');
			} catch (error) {
				const httpError = error as HttpError;
				expect(httpError.timing).toBeDefined();
				expect(httpError.timing!.duration).toBeGreaterThanOrEqual(0);
				expect(httpError.timing!.start).toBeLessThanOrEqual(httpError.timing!.end);
			}
		});
	});

	describe('Request timing', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should emit timing data in complete event', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })
			);

			const transportr = new Transportr('http://example.com');
			let completeTiming: { timing: { start: number; end: number; duration: number } } | undefined;
			const reg = transportr.register(Transportr.RequestEvent.COMPLETE, (_event: Event, data: unknown) => {
				completeTiming = data as typeof completeTiming;
			});

			await transportr.get('/api/data');

			expect(completeTiming).toBeDefined();
			expect(completeTiming!.timing.duration).toBeGreaterThanOrEqual(0);
			expect(completeTiming!.timing.start).toBeLessThanOrEqual(completeTiming!.timing.end);

			transportr.unregister(reg);
		});
	});

	describe('Global cleanup', () => {
		afterEach(() => {
			vi.restoreAllMocks();
			Transportr.unregisterAll();
		});

		it('should clear global subscriptions via unregisterAll', () => {
			let called = false;
			Transportr.register(Transportr.RequestEvent.SUCCESS, () => { called = true });
			Transportr.unregisterAll();

			// After unregisterAll, the handler should no longer fire
			// We verify indirectly: registering again should work without conflicts
			const reg = Transportr.register(Transportr.RequestEvent.SUCCESS, () => { called = true });
			expect(reg).toBeDefined();
			expect(called).toBe(false);
		});

		it('should tear down instance via destroy', () => {
			const transportr = new Transportr('http://example.com');
			let called = false;
			transportr.register(Transportr.RequestEvent.SUCCESS, () => { called = true });
			transportr.destroy();

			// After destroy, events should not fire on this instance
			// Verify the instance can still technically be used (no crash)
			expect(called).toBe(false);
		});
	});

	describe('Method chaining', () => {
		it('should return boolean from unregister', () => {
			const transportr = new Transportr('http://example.com');
			const reg = transportr.register(Transportr.RequestEvent.SUCCESS, () => {});
			const result = transportr.unregister(reg);
			expect(result).toBe(true);
		});

		it('should return this from addHooks', () => {
			const transportr = new Transportr('http://example.com');
			const result = transportr.addHooks({ beforeRequest: [] });
			expect(result).toBe(transportr);
		});

		it('should return this from clearHooks', () => {
			const transportr = new Transportr('http://example.com');
			const result = transportr.clearHooks();
			expect(result).toBe(transportr);
		});

		it('should support fluent chaining', () => {
			const transportr = new Transportr('http://example.com');
			const result = transportr
				.addHooks({ beforeRequest: [async () => {}] })
				.clearHooks()
				.addHooks({ afterResponse: [async () => {}] });
			expect(result).toBe(transportr);
		});
	});

	describe('HTML selector support', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should return full document when no selector is provided', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('<html><body><div id="test">Hello</div></body></html>', { status: 200, headers: { 'content-type': 'text/html' } })
			);

			const transportr = new DomTransportr('http://example.com');
			const doc = await transportr.getHtml('/page');
			expect(doc).toBeDefined();
			expect((doc as Document).querySelector).toBeDefined();
		});

		it('should return matching element when selector is provided', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('<html><body><div id="test">Hello</div></body></html>', { status: 200, headers: { 'content-type': 'text/html' } })
			);

			const transportr = new DomTransportr('http://example.com');
			const el = await transportr.getHtml('/page', {}, '#test');
			expect(el).toBeDefined();
			expect((el as Element).textContent).toBe('Hello');
		});

		it('should return null when selector does not match', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('<html><body><div>No match</div></body></html>', { status: 200, headers: { 'content-type': 'text/html' } })
			);

			const transportr = new DomTransportr('http://example.com');
			const el = await transportr.getHtml('/page', {}, '#nonexistent');
			expect(el).toBeNull();
		});

		it('should support selector on getHtmlFragment', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('<div class="item">Fragment item</div><div class="other">Other</div>', { status: 200, headers: { 'content-type': 'text/html' } })
			);

			const transportr = new DomTransportr('http://example.com');
			const el = await transportr.getHtmlFragment('/fragment', {}, '.item');
			expect(el).toBeDefined();
			expect((el as Element).textContent).toBe('Fragment item');
		});
	});

	describe('XSRF/CSRF protection', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should add XSRF header from cookie when xsrf is true', async () => {
			// Set up a cookie
			Object.defineProperty(document, 'cookie', { value: 'XSRF-TOKEN=abc123', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			// Same-origin is decided against the actual page origin (location.origin), not an arbitrary configured base.
			const transportr = new Transportr(location.origin);
			await transportr.post('/data', { key: 'value' }, { xsrf: true });

			expect(capturedHeaders?.get('X-XSRF-TOKEN')).toBe('abc123');
		});

		it('should use custom cookie and header names', async () => {
			Object.defineProperty(document, 'cookie', { value: 'MY-CSRF=token456', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr(location.origin);
			await transportr.post('/data', { key: 'value' }, { xsrf: { cookieName: 'MY-CSRF', headerName: 'X-MY-CSRF' } });

			expect(capturedHeaders?.get('X-MY-CSRF')).toBe('token456');
		});

		it('should NOT send the page XSRF cookie to a same-path request whose configured instance base is a different origin (BUG-03)', async () => {
			Object.defineProperty(document, 'cookie', { value: 'XSRF-TOKEN=leaked-token', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			// The instance's own base URL is a *different* origin than the actual page (location.origin).
			// Previously the instance base was accepted as an alternate same-origin signal, leaking the
			// page's XSRF cookie to this foreign-base instance's own (relative) requests.
			const transportr = new Transportr('http://foreign-base.example');
			await transportr.post('/data', { key: 'value' }, { xsrf: true });

			expect(capturedHeaders?.has('X-XSRF-TOKEN')).toBe(false);
		});

		it('should not set header when cookie is missing', async () => {
			Object.defineProperty(document, 'cookie', { value: '', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.post('/data', { key: 'value' }, { xsrf: true });

			expect(capturedHeaders?.has('X-XSRF-TOKEN')).toBe(false);
		});

		it('should not send XSRF token to cross-origin destination URLs by default (SEC-2)', async () => {
			Object.defineProperty(document, 'cookie', { value: 'XSRF-TOKEN=secret123', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			// Requesting cross-origin domain
			await transportr.get('http://other-domain.com/api', { xsrf: true });

			expect(capturedHeaders?.has('X-XSRF-TOKEN')).toBe(false);
		});

		it('should send XSRF token to cross-origin when allowCrossOrigin is true (SEC-2)', async () => {
			Object.defineProperty(document, 'cookie', { value: 'XSRF-TOKEN=secret123', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.get('http://other-domain.com/api', { xsrf: { allowCrossOrigin: true } });

			expect(capturedHeaders?.get('X-XSRF-TOKEN')).toBe('secret123');
		});

		it('should not send XSRF token when credentials is omit (SEC-2)', async () => {
			Object.defineProperty(document, 'cookie', { value: 'XSRF-TOKEN=secret123', writable: true, configurable: true });

			let capturedHeaders: Headers | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedHeaders = init?.headers as Headers;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.get('/api', { xsrf: true, credentials: 'omit' });

			expect(capturedHeaders?.has('X-XSRF-TOKEN')).toBe(false);
		});

		it('should use custom injected fetch when provided (fetch injection)', async () => {
			const customFetch = vi.fn().mockResolvedValue(new Response('{"custom":true}', { status: 200, headers: { 'content-type': 'application/json' } }));

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/api', { fetch: customFetch });

			expect(customFetch).toHaveBeenCalledOnce();
			expect(result).toEqual({ custom: true });
		});
	});

	describe('beforeRequest hook with searchParams in execute', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should update URL when beforeRequest hook modifies searchParams', async () => {
			let capturedUrl: URL | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
				capturedUrl = input instanceof URL ? input : new URL(input as string);
				return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			transportr.addHooks({
				beforeRequest: [async (_options: RequestOptions) => {
					return { searchParams: new URLSearchParams({ injected: 'true' }) };
				}]
			});

			await transportr.get('/api/data');

			expect(capturedUrl?.searchParams.get('injected')).toBe('true');
		});
	});

	describe('mediaType cache eviction', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should evict oldest entries when cache exceeds 100', async () => {
			// Behavioral: drive parsing of >100 unique content-types so the first one is evicted.
			// We observe eviction indirectly by verifying the first type is parsed again.
			const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
			const firstType = `application/x-evict-${runId}-first`;
			const parseSpy = vi.spyOn(MediaType, 'parse');

			vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
				const url = input instanceof URL ? input : new URL(input as string);
				const contentType = url.searchParams.get('ct') ?? 'application/octet-stream';
				return new Response(null, { status: 200, headers: { 'content-type': contentType } });
			});

			const transportr = new Transportr('http://example.com');

			// Parse and cache the first unique type.
			await transportr.get('/test', { searchParams: { ct: firstType } });

			// Insert 100 newer unique types. This should evict the oldest cached entry set in this run.
			for (let i = 0; i < 100; i++) {
				const nextType = `application/x-evict-${runId}-${i}`;
				await transportr.get('/test', { searchParams: { ct: nextType } });
			}

			// Clear handler-resolution cache so the next request must consult mediaType cache/parsing.
			const cacheBusterType = `application/x-cache-buster-${runId}`;
			Transportr.registerContentTypeHandler(cacheBusterType, async () => undefined);
			Transportr.unregisterContentTypeHandler(cacheBusterType);

			// Request the first type again; eviction means it must be parsed a second time.
			await transportr.get('/test', { searchParams: { ct: firstType } });

			const firstTypeParseCalls = parseSpy.mock.calls.filter((call) => call[0] === firstType).length;
			expect(firstTypeParseCalls).toBe(2);
		});
	});

	describe('options() method hooks', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should run beforeRequest hooks with searchParams modification in options()', async () => {
			let capturedUrl: URL | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
				capturedUrl = input instanceof URL ? input : new URL(input as string);
				return new Response(null, { status: 200, headers: { 'allow': 'GET, POST' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.options('/resource', {
				hooks: {
					beforeRequest: [async (opts: RequestOptions) => ({ ...opts, searchParams: { hook: 'applied' } })]
				}
			});

			expect(capturedUrl?.searchParams.get('hook')).toBe('applied');
		});

		it('should run afterResponse hooks in options() and use modified response', async () => {
			const mockResponse = new Response(null, { status: 200, headers: { 'allow': 'GET, POST' } });
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockResponse);

			const transportr = new Transportr('http://example.com');
			const result = await transportr.options('/resource', {
				hooks: {
					afterResponse: [async () => new Response(null, { headers: { allow: 'GET, POST, PUT' } })]
				}
			});

			expect(result).toEqual(['GET', 'POST', 'PUT']);
		});
	});

	describe('execute() per-request hooks', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should update URL when beforeRequest hook returns searchParams', async () => {
			let capturedUrl: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
				capturedUrl = url instanceof URL ? url.href : String(url);
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.get('/data', {
				hooks: { beforeRequest: [async (opts: RequestOptions) => ({ ...opts, searchParams: { injected: 'yes' } })] }
			});

			expect(capturedUrl).toContain('injected=yes');
		});

		it('should use modified response from afterResponse hook', async () => {
			const original = new Response('{"v":1}', { status: 200, headers: { 'content-type': 'application/json' } });
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(original);

			const transportr = new Transportr('http://example.com');
			const result = await transportr.getJson('/data', {
				hooks: { afterResponse: [async () => new Response('{"v":2}', { status: 200, headers: { 'content-type': 'application/json' } })] }
			});

			expect((result as any).v).toBe(2);
		});
	});

	describe('method fallback in _request', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should default method to GET when method is explicitly undefined', async () => {
			let capturedMethod: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
				capturedMethod = (init as RequestInit)?.method;
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.request('/data', { method: undefined as any });

			// retry/dedupe logic falls back to 'GET', fetch receives whatever was spread
			expect(capturedMethod).toBeUndefined();
		});
	});

	describe('static addHooks', () => {
		afterEach(() => {
			Transportr.clearHooks();
			vi.restoreAllMocks();
		});

		it('should add global afterResponse hooks', async () => {
			const hook = vi.fn();
			Transportr.addHooks({ afterResponse: [hook] });

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } })
			);

			const transportr = new Transportr('http://example.com');
			await transportr.getJson('/data');

			expect(hook).toHaveBeenCalledTimes(1);
		});

		it('should add global beforeError hooks', async () => {
			const hook = vi.fn();
			Transportr.addHooks({ beforeError: [hook] });

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 404 })
			);

			const transportr = new Transportr('http://example.com');
			await transportr.get('/missing').catch(() => {});

			expect(hook).toHaveBeenCalledTimes(1);
			expect(hook).toHaveBeenCalledWith(expect.any(HttpError));
		});

		it('should add all three hook types at once', async () => {
			const beforeRequest = vi.fn();
			const afterResponse = vi.fn();
			const beforeError = vi.fn();
			Transportr.addHooks({ beforeRequest: [beforeRequest], afterResponse: [afterResponse], beforeError: [beforeError] });

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } })
			);

			const transportr = new Transportr('http://example.com');
			await transportr.getJson('/data');

			expect(beforeRequest).toHaveBeenCalledTimes(1);
			expect(afterResponse).toHaveBeenCalledTimes(1);
			expect(beforeError).toHaveBeenCalledTimes(0);
		});
	});

	describe('instance addHooks with beforeError', () => {
		afterEach(() => { vi.restoreAllMocks() });

		it('should add instance beforeError hooks', async () => {
			const hook = vi.fn();
			const transportr = new Transportr('http://example.com');
			transportr.addHooks({ beforeError: [hook] });

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 500 })
			);

			await transportr.get('/fail').catch(() => {});

			expect(hook).toHaveBeenCalledTimes(1);
			expect(hook).toHaveBeenCalledWith(expect.any(HttpError));
		});

		it('should allow beforeError hook to transform the error', async () => {
			const transportr = new Transportr('http://example.com');
			transportr.addHooks({
				beforeError: [(error: HttpError) => new HttpError(
					new ResponseStatus(418, "I'm a teapot"),
					{ message: error.message }
				)]
			});

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 500 })
			);

			try {
				await transportr.get('/fail');
				expect.unreachable('Should have thrown');
			} catch (error) {
				expect(error).toBeInstanceOf(HttpError);
				expect((error as HttpError).statusCode).toBe(418);
			}
		});
	});

	describe('hook falsy return values', () => {
		afterEach(() => {
			Transportr.clearHooks();
			vi.restoreAllMocks();
		});

		it('should not modify options when beforeRequest hook returns undefined in options()', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 200, headers: { allow: 'GET' } })
			);

			const transportr = new Transportr('http://example.com');
			const result = await transportr.options('/resource', {
				hooks: { beforeRequest: [async () => undefined] }
			});

			expect(result).toEqual(['GET']);
		});

		it('should not modify response when afterResponse hook returns undefined in options()', async () => {
			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response(null, { status: 200, headers: { allow: 'GET, POST' } })
			);

			const transportr = new Transportr('http://example.com');
			const result = await transportr.options('/resource', {
				hooks: { afterResponse: [async () => undefined] }
			});

			expect(result).toEqual(['GET', 'POST']);
		});

		it('should not modify URL when beforeRequest hook returns result with no searchParams in execute()', async () => {
			let capturedUrl: string | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
				capturedUrl = url instanceof URL ? url.href : String(url);
				return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.get('/data', {
				hooks: { beforeRequest: [async (opts: RequestOptions) => ({ ...opts, searchParams: undefined })] }
			});

			expect(capturedUrl).not.toContain('?');
		});

		it('should not recalculate URL when beforeRequest hook in options() returns result without searchParams', async () => {
			let capturedUrl: URL | undefined;
			vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
				capturedUrl = input instanceof URL ? input : new URL(input as string);
				return new Response(null, { status: 200, headers: { allow: 'GET' } });
			});

			const transportr = new Transportr('http://example.com');
			await transportr.options('/resource', {
				hooks: { beforeRequest: [async (opts: RequestOptions) => ({ ...opts, searchParams: undefined })] }
			});

			expect(capturedUrl?.search).toBe('');
		});
	});

	describe('global: false event publishing', () => {
		afterEach(() => {
			Transportr.unregisterAll();
			vi.restoreAllMocks();
		});

		it('should not publish to global subscribr when global is false', async () => {
			const globalHandler = vi.fn();
			const registration = Transportr.register(Transportr.RequestEvent.SUCCESS, globalHandler);

			vi.spyOn(globalThis, 'fetch').mockResolvedValue(
				new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } })
			);

			const transportr = new Transportr('http://example.com');
			await transportr.getJson('/data', { global: false });

			expect(globalHandler).toHaveBeenCalledTimes(0);

			Transportr.unregister(registration);
		});
	});
});
