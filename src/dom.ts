import { Transportr } from './transportr.js';
import { getHtmlFragmentHandlerForPreset, getHtmlHandlerForPreset, getXmlHandlerForPreset, handleCss, handleImage, handleScript, resolveSanitizationOptions } from './dom/handlers.js';
import type { DisposableStylesheet, RequestOptions, ResponseHandler, SanitizationOptions, SanitizationPreset } from './index.js';

/** The result of an optional selector query: the parsed root for an empty selector, otherwise the first matching element (or `null`). */
type SelectorResult<S extends string, Root> = S extends '' ? Root : string extends S ? Root | Element | null : Element | null;

/** A sanitization preset name or a full sanitization policy. */
type SanitizationPolicy = SanitizationPreset | SanitizationOptions;

/**
 * Creates a response handler that parses a sanitized HTML Document. Use it with `ResponsePromise.as()` on any
 * request; it sends `Accept: text/html`.
 * @param policy The sanitization preset or policy. Defaults to `'strict'`.
 * @returns A response handler resolving to the parsed Document.
 * @example
 * ```typescript
 * const page = await api.get('/page').as(html());
 * ```
 */
const html = (policy: SanitizationPolicy = 'strict'): ResponseHandler<Document> => getHtmlHandlerForPreset(policy);

/**
 * Creates a response handler that parses a sanitized HTML DocumentFragment. Use it with `ResponsePromise.as()` on
 * any request; it sends `Accept: text/html`.
 * @param policy The sanitization preset or policy. Defaults to `'strict'`.
 * @returns A response handler resolving to the parsed DocumentFragment.
 */
const fragment = (policy: SanitizationPolicy = 'strict'): ResponseHandler<DocumentFragment> => getHtmlFragmentHandlerForPreset(policy);

/**
 * Creates a response handler that parses a sanitized XML Document. Use it with `ResponsePromise.as()` on any
 * request; it sends `Accept: application/xml`.
 * @param policy The sanitization preset or policy. Defaults to `'strict'`.
 * @returns A response handler resolving to the parsed Document.
 */
const xml = (policy: SanitizationPolicy = 'strict'): ResponseHandler<Document> => getXmlHandlerForPreset(policy);

/**
 * Returns the response handler that runs a script by appending it to the document head (browser only).
 * Use it with `ResponsePromise.as()` on any request; it sends `Accept: text/javascript`.
 *
 * **Security Warning:** This executes arbitrary JavaScript from the response. Only use it with fully trusted sources.
 * @returns A response handler resolving once the script has loaded.
 */
const script = (): ResponseHandler<void> => handleScript;

/**
 * Returns the response handler that applies a stylesheet through a Blob URL (browser only). Use it with
 * `ResponsePromise.as()` on any request; it sends `Accept: text/css`.
 * @returns A response handler resolving to the applied stylesheet, removable via its `dispose()` method.
 */
const stylesheet = (): ResponseHandler<DisposableStylesheet> => handleCss;

/**
 * Returns the response handler that loads an image element (browser only). Use it with `ResponsePromise.as()` on
 * any request; it sends `Accept: image/*`.
 * @returns A response handler resolving to the loaded image element.
 */
const image = (): ResponseHandler<HTMLImageElement> => handleImage;

/**
 * A {@link Transportr} with DOM conveniences for sanitized HTML and XML, scripts, stylesheets and images.
 * It shares global state with `Transportr`: global hooks, events, `abortAll()`, request deduplication and the
 * content-type handler registry.
 */
class DomTransportr extends Transportr {
	/**
	 * Gets the sanitized XML document at the given path.
	 *
	 * @param path The path to the resource you want to get.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the parsed XML Document.
	 */
	getXml(path?: string, options?: RequestOptions): Promise<Document> {
		return this.getWith(path, options, (defaults) => xml(resolveSanitizationOptions(options, defaults)));
	}

	/**
	 * Gets the sanitized HTML document at the given path.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector Omitted, so the whole document is returned.
	 * @returns A promise that resolves to the parsed Document.
	 */
	getHtml(path?: string, options?: RequestOptions, selector?: undefined): Promise<Document>;
	/**
	 * Gets the sanitized HTML document at the given path and returns the first element matching `selector`.
	 * An empty selector returns the whole document.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector A CSS selector to extract a specific element from the parsed HTML.
	 * @returns A promise that resolves to the matching element (or `null`), or the Document for an empty selector.
	 */
	getHtml<S extends string>(path: string | undefined, options: RequestOptions | undefined, selector: S): Promise<SelectorResult<S, Document>>;
	/**
	 * Get the HTML content of the specified path.
	 * When a selector is provided, returns only the first matching element from the parsed document.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector An optional CSS selector to extract a specific element from the parsed HTML.
	 * @returns A promise that resolves to a Document, or the matching Element (or `null`) when a selector is provided.
	 */
	getHtml(path?: string, options?: RequestOptions, selector?: string): Promise<Document | Element | null> {
		return this.getWith(path, options, (defaults) => html(resolveSanitizationOptions(options, defaults))).then((document) => selector ? document.querySelector(selector) : document);
	}

	/**
	 * Gets the sanitized HTML fragment at the given path.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector Omitted, so the whole fragment is returned.
	 * @returns A promise that resolves to the parsed DocumentFragment.
	 */
	getHtmlFragment(path?: string, options?: RequestOptions, selector?: undefined): Promise<DocumentFragment>;
	/**
	 * Gets the sanitized HTML fragment at the given path and returns the first element matching `selector`.
	 * An empty selector returns the whole fragment.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector A CSS selector to extract a specific element from the parsed fragment.
	 * @returns A promise that resolves to the matching element (or `null`), or the DocumentFragment for an empty selector.
	 */
	getHtmlFragment<S extends string>(path: string | undefined, options: RequestOptions | undefined, selector: S): Promise<SelectorResult<S, DocumentFragment>>;
	/**
	 * It returns a promise that resolves to the HTML fragment at the given path.
	 * When a selector is provided, returns only the first matching element from the parsed fragment.
	 *
	 * @param path The path to the resource.
	 * @param options The options for the request.
	 * @param selector An optional CSS selector to extract a specific element from the parsed fragment.
	 * @returns A promise that resolves to a DocumentFragment, or the matching Element (or `null`) when a selector is provided.
	 */
	getHtmlFragment(path?: string, options?: RequestOptions, selector?: string): Promise<DocumentFragment | Element | null> {
		return this.getWith(path, options, (defaults) => fragment(resolveSanitizationOptions(options, defaults))).then((result) => selector ? result.querySelector(selector) : result);
	}

	/**
	 * It gets a script from the server, and appends the script to the Document HTMLHeadElement
	 * @param path The path to the script.
	 * @param options The options for the request.
	 * @returns A promise that resolves once the script has loaded.
	 */
	getScript(path?: string, options?: RequestOptions): Promise<void> {
		return this.getWith(path, options, script);
	}

	/**
	 * Gets a stylesheet from the server and applies it via a Blob URL.
	 * The stylesheet stays applied until its `dispose()` method removes it and revokes the URL.
	 * @param path The path to the stylesheet.
	 * @param options The options for the request.
	 * @returns A promise that resolves to the applied stylesheet.
	 */
	getStylesheet(path?: string, options?: RequestOptions): Promise<DisposableStylesheet> {
		return this.getWith(path, options, stylesheet);
	}

	/**
	 * It returns a promise that resolves to an `HTMLImageElement`.
	 * The object URL created to load the image is automatically revoked to prevent memory leaks.
	 * Only available in a browser environment; Node.js loaders reject promptly.
	 * @param path The path to the image.
	 * @param options The options for the request.
	 * @returns A promise that resolves to an `HTMLImageElement`.
	 */
	getImage(path?: string, options?: RequestOptions): Promise<HTMLImageElement> {
		return this.getWith(path, options, image);
	}

	/**
	 * A string representation of the DomTransportr instance.
	 * @returns The string 'DomTransportr'.
	 */
	override get [Symbol.toStringTag](): string {
		return 'DomTransportr';
	}
}

export { DomTransportr, html, fragment, xml, script, stylesheet, image };
export type { SelectorResult, SanitizationPolicy };
export type { DisposableStylesheet, ElementAttributes, ResourceLoaderOptions, SanitizationOptions, SanitizationPreset } from './index.js';
