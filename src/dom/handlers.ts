import { accepting } from '../utils.js';
import { DefaultContentType } from '../internal-constants.js';
import type { DOMPurify, Config as SanitizerOptions } from 'dompurify';
import type { DisposableStylesheet, RequestOptions, ResourceLoaderOptions, ResponseHandler, SanitizationPreset, SanitizationOptions, SanitizationConfiguration } from '../index.js';

type PreservedScript = { attributes: Array<[name: string, value: string]>; content: string };

type DomContext = {
	window: Window & typeof globalThis;
	document: Document;
	DOMParser: typeof DOMParser;
	NodeFilter: typeof NodeFilter;
};

/**
 * Asserts that a value is of type `never`, used for exhaustive checks.
 * @param value The value that should be of type `never`.
 * @throws {Error} Always throws an error with a message indicating the unhandled value.
 */
const assertNever = (value: never) => { throw new Error(`Unhandled sanitization preset: ${value}`) };

const balancedSanitizerOptions: SanitizerOptions = { ALLOW_ARIA_ATTR: true, ALLOW_DATA_ATTR: true, KEEP_CONTENT: true };
const relaxedSanitizerOptions: SanitizerOptions = { ...balancedSanitizerOptions, ALLOW_UNKNOWN_PROTOCOLS: true };

const defaultTemplateScriptTypes = [
	'text/x-jquery-tmpl',
	'text/x-jquery-template',
	'text/template',
	'text/ng-template',
	'text/x-handlebars-template',
	'text/x-mustache-template'
];

const normalizeSanitizationOptions = (policy: SanitizationPreset | SanitizationOptions): SanitizationConfiguration => {
	const allowStyles = typeof policy === 'string' ? false : policy.allowStyles === true;

	return typeof policy === 'string' ?
		{ preset: policy, preserveTemplateScripts: false, templateScriptTypes: [], allowScripts: false, allowStyles } :
		{ preset: policy.preset ?? 'strict', preserveTemplateScripts: policy.preserveTemplateScripts === true, templateScriptTypes: policy.templateScriptTypes ?? [], allowScripts: policy.allowScripts === true, allowStyles };
};

const normalizeScriptType = (type: string) => type.trim().toLowerCase();

const buildTemplateScriptTypeSet = (policy: SanitizationConfiguration) => {
	const types = policy.preserveTemplateScripts ? [ ...defaultTemplateScriptTypes, ...policy.templateScriptTypes ] : policy.templateScriptTypes;

	return new Set(types.map(normalizeScriptType).filter(Boolean));
};

const extractScriptsFromMarkup = (context: DomContext, markup: string, shouldPreserve: (script: HTMLScriptElement) => boolean, placeholderPrefix: string): { markup: string, placeholders: Map<string, PreservedScript> } => {
	const { document } = context;
	const fragment = document.createRange().createContextualFragment(markup);
	const scripts = Array.from(fragment.querySelectorAll('script'));

	if (scripts.length === 0) { return { markup, placeholders: new Map() } }

	const preservedScripts = new Map<string, PreservedScript>();
	for (let i = 0, length = scripts.length; i < length; i++) {
		const script = scripts[i];

		if (!shouldPreserve(script)) { continue }

		// Per-call random token so placeholders can't be guessed and pre-embedded by attacker-controlled content.
		const placeholder = `__TRANSPORTR_${placeholderPrefix}_${Math.random().toString(36).slice(2)}_${i}_${preservedScripts.size}__`;
		preservedScripts.set(placeholder, {
			attributes: Array.from(script.attributes, ({ name, value }) => [ name, value ]),
			content: script.textContent ?? ''
		});
		script.replaceWith(document.createTextNode(placeholder));
	}

	if (preservedScripts.size === 0) { return { markup, placeholders: preservedScripts } }

	const container = document.createElement('div');
	container.append(fragment);

	return { markup: container.innerHTML, placeholders: preservedScripts };
};

const extractTemplateScriptsFromMarkup = (context: DomContext, markup: string, allowedTemplateTypes: Set<string>): { markup: string, placeholders: Map<string, PreservedScript> } => {
	if (allowedTemplateTypes.size === 0) { return { markup, placeholders: new Map() } }

	return extractScriptsFromMarkup(context, markup, (script) => allowedTemplateTypes.has(normalizeScriptType(script.getAttribute('type') ?? '')), 'TEMPLATE_SCRIPT');
};

const restoreTemplateScriptsInMarkup = (context: DomContext, markup: string, placeholders: Map<string, PreservedScript>): string => {
	if (placeholders.size === 0) { return markup }

	const { document, NodeFilter } = context;
	const container = document.createElement('div');
	container.innerHTML = markup;

	// Collect text nodes up front and replace each node in a single pass.
	const pending: Text[] = [];
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	let node: Node | null;
	while ((node = walker.nextNode())) { pending.push(node as Text) }

	for (let i = 0, length = pending.length; i < length; i++) {
		const textNode = pending[i];
		if (!textNode.parentNode) { continue }

		const text = textNode.nodeValue;
		if (text === null) { continue }

		let cursor = 0;
		let foundPlaceholder = false;
		const replacement = document.createDocumentFragment();

		for (let nextIndex = -1, nextPlaceholder = '', nextScript;; nextScript = undefined) {
			for (const [ placeholder, script ] of placeholders) {
				const placeholderIndex = text.indexOf(placeholder, cursor);
				if (placeholderIndex === -1) { continue }

				if (nextIndex === -1 || placeholderIndex < nextIndex) {
					nextIndex = placeholderIndex;
					nextPlaceholder = placeholder;
					nextScript = script;
				}
			}

			if (nextIndex === -1 || !nextScript) { break }

			foundPlaceholder = true;

			if (nextIndex > cursor) { replacement.append(document.createTextNode(text.slice(cursor, nextIndex))) }

			const script = document.createElement('script');
			for (let j = 0, attrLength = nextScript.attributes.length; j < attrLength; j++) {
				const [ name, value ] = nextScript.attributes[j];
				script.setAttribute(name, value);
			}
			script.textContent = nextScript.content;
			replacement.append(script);

			cursor = nextIndex + nextPlaceholder.length;
		}

		if (!foundPlaceholder) { continue }

		if (cursor < text.length) { replacement.append(document.createTextNode(text.slice(cursor))) }

		textNode.parentNode.replaceChild(replacement, textNode);
	}

	return container.innerHTML;
};

/**
 * Manages lazy initialization of DOM and sanitization environments.
 * Unifies initialization state and provides typed access to resources.
 */
class EnvironmentManager {
	#domReady: Promise<DomContext> | undefined;

	/**
	 * Ensures a private DOM environment is available (document, DOMParser, DocumentFragment).
	 * In browser environments the DOM is already present and this resolves immediately.
	 * In Node.js, jsdom is lazily imported and kept private to this library.
	 * @returns A Promise that resolves to the DOM context.
	 */
	domReady = (): Promise<DomContext> => {
		if (this.#domReady) { return this.#domReady }

		const isDOMAvailable = typeof document !== 'undefined' && typeof DOMParser !== 'undefined' && typeof DocumentFragment !== 'undefined';

		return this.#domReady = isDOMAvailable ? Promise.resolve({ window, document, DOMParser, NodeFilter }) : import(/* @vite-ignore */ 'jsdom').then(({ JSDOM }) => {
			const { window } = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { url: 'http://localhost' });

			return { window: window as unknown as Window & typeof globalThis, document: window.document, DOMParser: window.DOMParser, NodeFilter: window.NodeFilter };
		}).catch(() => {
			this.#domReady = undefined;
			throw new Error('jsdom is required for HTML/XML/DOM features in Node.js environments. Install it with: npm install jsdom');
		});
	};

	/**
	 * Creates an owned DOMPurify instance for the private DOM context.
	 * @returns A Promise that resolves to the DOMPurify instance.
	 */
	getSanitizer = async (): Promise<DOMPurify> => {
		const context = await this.domReady();
		const { default: createDOMPurify } = await import('dompurify');

		return createDOMPurify(context.window);
	};

	getContext = (): Promise<DomContext> => this.domReady();
}

const env = new EnvironmentManager();

/**
 * Sanitizes the response text and parses it as a DOM Document using DOMParser.
 * @param response The response to parse.
 * @param mimeType The MIME type to use when parsing the document.
 * @returns A Promise that resolves to a parsed Document.
 */
const parseSanitizedDocument = async (response: Response, mimeType: DOMParserSupportedType): Promise<Document> => {
	return parseDocumentWithPreset(response, mimeType, 'strict');
};

/** MIME types parsed as arbitrary XML rather than with DOMPurify's HTML element allowlist. */
const xmlMimeTypes = new Set<DOMParserSupportedType>([ 'application/xml', 'text/xml' ]);
/** Elements that must never survive XML sanitization, even though arbitrary element names are allowed. */
const unsafeXmlTags = new Set([ 'script', 'iframe', 'object', 'embed', 'applet', 'base', 'meta', 'link', 'frame', 'frameset' ]);
/** The namespace DOMPurify's XHTML parser stamps onto the root element. */
const xhtmlNamespace = 'http://www.w3.org/1999/xhtml';
/** Namespaces DOMPurify accepts without being told about them. */
const defaultXmlNamespaces = [ xhtmlNamespace, 'http://www.w3.org/2000/svg', 'http://www.w3.org/1998/Math/MathML' ];
const xmlProlog = /^\s*<\?xml[^>]*\?>\s*/;
const namespaceDeclaration = /xmlns(?::[\w.-]+)?\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * Collects the namespaces a document declares so DOMPurify does not reject its own elements.
 * @param markup The source markup.
 * @returns The declared namespaces, plus the ones DOMPurify allows by default.
 */
const collectXmlNamespaces = (markup: string): string[] => {
	const namespaces = [ ...defaultXmlNamespaces ];
	for (const [ , quoted, apostrophed ] of markup.matchAll(namespaceDeclaration)) {
		const namespace = quoted ?? apostrophed;
		if (namespace !== undefined && namespace !== '') { namespaces.push(namespace) }
	}

	return namespaces;
};

/**
 * Returns DOMPurify options for sanitizing arbitrary XML. XML vocabularies are open-ended, so every
 * element and attribute name is permitted except those that are inherently unsafe; DOMPurify's value
 * checks (unsafe URI schemes, DOM clobbering) still apply.
 * @param policy The resolved sanitization policy.
 * @param markup The source markup, used to discover the namespaces it declares.
 * @returns DOMPurify options for an XML document.
 */
const getXmlSanitizerOptions = (policy: SanitizationConfiguration, markup: string): SanitizerOptions => {
	const forbiddenTags = new Set(unsafeXmlTags);
	if (policy.allowScripts) { forbiddenTags.delete('script') }
	if (policy.allowStyles) { forbiddenTags.delete('link') }

	return {
		PARSER_MEDIA_TYPE: 'application/xhtml+xml',
		ALLOWED_NAMESPACES: collectXmlNamespaces(markup),
		// XHTML parsing is case-sensitive, so DOMPurify never case-folds tag/attribute names here and a lowercase FORBID_TAGS entry alone would not match `<SCRIPT>`.
		// FORBID_TAGS still overrides ALLOWED_TAGS for the canonical spelling; the predicate declines to add any other casing.
		FORBID_TAGS: [ ...forbiddenTags ],
		ADD_TAGS: (tagName: string) => !forbiddenTags.has(tagName.toLowerCase()),
		ADD_ATTR: (attributeName: string) => policy.allowScripts || !attributeName.toLowerCase().startsWith('on')
	};
};

/**
 * Returns DOMPurify options for the resolved policy. When `allowScripts` is set, `script` is
 * added to DOMPurify's own allowed-tags list (`ADD_TAGS`) so real, executable `<script>` elements
 * of any `type` — including a remote `src` — survive natively.
 * @param policy The resolved sanitization policy.
 * @returns DOMPurify options, or undefined to use DOMPurify defaults.
 */
const getSanitizerOptionsForPreset = (policy: SanitizationConfiguration): SanitizerOptions | undefined => {
	let baseOptions: SanitizerOptions | undefined;
	switch (policy.preset) {
		case 'bypass': case 'strict': baseOptions = undefined; break;
		case 'balanced': baseOptions = balancedSanitizerOptions; break;
		case 'relaxed': baseOptions = relaxedSanitizerOptions; break;
		default: assertNever(policy.preset);
	}

	const addTags: string[] = [];

	if (policy.allowScripts) { addTags.push('script') }
	if (policy.allowStyles) {
		addTags.push('link');
		addTags.push('style');
	}

	if (addTags.length === 0) { return baseOptions }

	return {
		...baseOptions,
		...(addTags.length > 0 ? { ADD_TAGS: addTags } : {}),
		...((policy.allowScripts || policy.allowStyles) ? { ALLOW_UNKNOWN_PROTOCOLS: true } : {}),
		// DOMPurify's mXSS namespace-confusion guard misreads markup-like script text content (e.g. template placeholders) as an attack; allowScripts already trusts that content.
		...(policy.allowScripts ? { SAFE_FOR_XML: false } : {})
	};
};

/**
 * Runs DOMPurify while preserving configured JavaScript-bearing and style-bearing attributes.
 * @param sanitizer The DOMPurify instance.
 * @param markup The markup to sanitize.
 * @param sanitizerOptions The DOMPurify configuration for this sanitization pass.
 * @param allowScripts Whether JavaScript-bearing attributes should be preserved.
	* @param allowStyles Whether style-bearing attributes should be preserved.
	* @returns Sanitized markup with requested attributes preserved.
 */
const sanitizeWithAllowedAttributes = (sanitizer: DOMPurify, markup: string, sanitizerOptions: SanitizerOptions | undefined, allowScripts: boolean, allowStyles: boolean): string => {
	const elementHook = (node: Node) => {
		const element = node as Element;
		if (!allowStyles || element.tagName !== 'LINK') { return }

		// rel is a space-separated token list (e.g. "stylesheet preload"), not a single value.
		const relTokens = (element.getAttribute('rel') ?? '').trim().toLowerCase().split(/\s+/);
		if (!relTokens.includes('stylesheet')) { element.remove() }
	};

	const hook = (_node: Node, data: { attrName?: string; attrValue?: string; forceKeepAttr?: boolean; forceKeep?: boolean }) => {
		if (allowStyles && data.attrName === 'style') {
			data.forceKeepAttr = true;
			data.forceKeep = true;
			return;
		}

		const node = _node as Element;
		if (allowStyles && node.tagName === 'LINK' && (data.attrName === 'href' || data.attrName === 'rel')) {
			data.forceKeepAttr = true;
			data.forceKeep = true;
			return;
		}

		if (allowScripts && data.attrName?.startsWith('on')) {
			data.forceKeepAttr = true;
			data.forceKeep = true;
			return;
		}

		if (allowScripts && data.attrValue?.trim().toLowerCase().startsWith('javascript:')) {
			data.forceKeepAttr = true;
			data.forceKeep = true;
		}
	};

	sanitizer.addHook('uponSanitizeElement', elementHook);
	sanitizer.addHook('uponSanitizeAttribute', hook);
	try {
		const sanitized = sanitizer.sanitize(markup, sanitizerOptions);

		return typeof sanitized === 'string' ? sanitized : String(sanitized);
	} finally {
		sanitizer.removeAllHooks();
	}
};

/**
 * Sanitizes markup for a preset, or returns raw markup when bypassing sanitization.
 * When `allowScripts` is set, script tags and JavaScript-bearing attributes are preserved,
 * while the rest of DOMPurify sanitization remains active.
 * @param markup The source markup.
 * @param policy The sanitization policy.
 * @param mimeType The MIME type the sanitized markup will be parsed as.
 * @returns Sanitized (or raw) markup as a string.
 */
const sanitizeMarkupForPreset = async (markup: string, policy: SanitizationPreset | SanitizationOptions, mimeType: DOMParserSupportedType = 'text/html'): Promise<string> => {
	const resolvedPolicy = normalizeSanitizationOptions(policy);
	if (resolvedPolicy.preset === 'bypass') { return markup }

	const isXml = xmlMimeTypes.has(mimeType);
	const presetOptions = getSanitizerOptionsForPreset(resolvedPolicy);
	// DOMPurify drops everything outside <body> unless told otherwise — needed even for fragments, since
	// the source markup may be a full page (e.g. a stylesheet <link> living in <head>). XML has no such
	// wrapper, and WHOLE_DOCUMENT would graft one onto the sanitized output.
	const sanitizerOptions = isXml ? { ...presetOptions, ...getXmlSanitizerOptions(resolvedPolicy, markup) } : { ...presetOptions, WHOLE_DOCUMENT: true };
	// A prolog is only valid at the very start of a document; DOMPurify wraps its input, which would
	// make the markup malformed and sanitize to nothing.
	const sourceMarkup = isXml ? markup.replace(xmlProlog, '') : markup;

	const [ context, sanitizer ] = await Promise.all([ env.getContext(), env.getSanitizer() ]);

	// ADD_TAGS already allows every <script> natively, so there's nothing left to extract/restore here.
	if (resolvedPolicy.allowScripts) { return finalizeXmlNamespace(sanitizeWithAllowedAttributes(sanitizer, sourceMarkup, sanitizerOptions, true, resolvedPolicy.allowStyles), isXml, markup) }

	const { markup: extractedMarkup, placeholders } = extractTemplateScriptsFromMarkup(context, sourceMarkup, buildTemplateScriptTypeSet(resolvedPolicy));
	const sanitized = resolvedPolicy.allowStyles ? sanitizeWithAllowedAttributes(sanitizer, extractedMarkup, sanitizerOptions, false, true) : sanitizer.sanitize(extractedMarkup, sanitizerOptions);

	return finalizeXmlNamespace(restoreTemplateScriptsInMarkup(context, typeof sanitized === 'string' ? sanitized : String(sanitized), placeholders), isXml, markup);
};

/**
 * Removes the XHTML namespace DOMPurify's XML parser stamps onto the root element when the source
 * document did not declare it, so element namespaces survive sanitization unchanged.
 * @param sanitizedMarkup The sanitized markup.
 * @param isXml Whether the markup was sanitized as XML.
 * @param sourceMarkup The original markup.
 * @returns The markup with the injected namespace removed.
 */
const finalizeXmlNamespace = (sanitizedMarkup: string, isXml: boolean, sourceMarkup: string): string => {
	if (!isXml || sourceMarkup.includes(xhtmlNamespace)) { return sanitizedMarkup }

	return sanitizedMarkup.replace(` xmlns="${xhtmlNamespace}"`, '');
};

/**
 * Parses response markup into a Document based on the given preset.
 * @param response The response to parse.
 * @param mimeType The target mime type for DOMParser.
	* @param policy The sanitization policy.
 * @returns A parsed document.
 */
const parseDocumentWithPreset = async (response: Response, mimeType: DOMParserSupportedType, policy: SanitizationPreset | SanitizationOptions): Promise<Document> => {
	const context = await env.getContext();

	const markup = await sanitizeMarkupForPreset(await response.text(), policy, mimeType);

	return new context.DOMParser().parseFromString(markup, mimeType);
};

/**
 * Parses response markup into a DocumentFragment based on the given preset.
 * @param response The response to parse.
	* @param policy The sanitization policy.
 * @returns A parsed fragment.
 */
const parseFragmentWithPreset = async (response: Response, policy: SanitizationPreset | SanitizationOptions): Promise<DocumentFragment> => {
	const context = await env.getContext();

	const markup = await sanitizeMarkupForPreset(await response.text(), policy);

	return context.document.createRange().createContextualFragment(markup);
};

const unsupportedResourceLoader = (name: string): Error => new Error(`${name} loading is only supported in a browser environment`);

const abortError = (): DOMException => new DOMException('The resource loader was aborted', 'AbortError');

/**
 * Creates an object URL from the response blob, constructs a Promise with the given executor,
 * and ensures the URL is revoked after the promise settles.
 * @param response The response to create the object URL from.
 * @param loaderName The name used in the unsupported-environment error.
 * @param options Optional abort and trusted resource attributes.
 * @param executor A function receiving the private DOM context, object URL, settlement callback, and cleanup registration callback.
 * @returns A Promise that resolves to the value produced by the executor.
 */
const withObjectURL = async <T>(response: Response, loaderName: string, options: ResourceLoaderOptions | undefined, executor: (context: DomContext, objectURL: string, settle: (callback: () => T, reason?: unknown, retainObjectURL?: boolean) => void, registerCleanup: (cleanup: VoidFunction) => void) => void): Promise<T> => {
	const context = await env.getContext();
	const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined' && window === context.window && document === context.document;

	if (!isBrowser) { throw unsupportedResourceLoader(loaderName) }

	if (options?.signal?.aborted) { throw abortError() }

	let settled = false;
	let retainObjectURL = false;
	let cleanup: VoidFunction | undefined;
	const objectURL = URL.createObjectURL(await response.blob());
	const { promise, resolve, reject } = Promise.withResolvers<T>();

	const settle = (callback: () => T, cause?: unknown, shouldRetainObjectURL = false): void => {
		if (settled) { return }

		settled = true;
		retainObjectURL = cause === undefined && shouldRetainObjectURL;

		if (cause !== undefined) {
			cleanup?.();
			reject(cause instanceof Error || cause instanceof DOMException ? cause : new Error('Resource loader failed', { cause }));

			return;
		}

		resolve(callback());
	};

	const abortListener = (): void => {
		cleanup?.();
		settle(() => undefined as T, abortError());
	};

	try {
		options?.signal?.addEventListener('abort', abortListener, { once: true });

		if (options?.signal?.aborted) {
			abortListener();
		} else {
			try { executor(context, objectURL, settle, (ownedCleanup) => { cleanup = ownedCleanup }) } catch (cause) {
				settle(() => undefined as T, cause);
			}
		}

		// Awaited so the URL is not revoked while the browser is still loading it.
		return await promise;
	} finally {
		options?.signal?.removeEventListener('abort', abortListener);

		if (!retainObjectURL) { URL.revokeObjectURL(objectURL) }
	}
};

/**
 * Resolves an effective sanitization policy.
 *
 * Precedence:
 * request sanitization > request sanitizePreset > instance sanitization > instance sanitizePreset > strict.
 * @param requestOptions Request-level options for the current call.
 * @param instanceOptions Instance-level default request options.
 * @returns The resolved sanitization policy.
 */
const resolveSanitizationOptions = (requestOptions: RequestOptions | undefined, instanceOptions: Readonly<RequestOptions>): SanitizationOptions => {
	const requestSanitization = requestOptions?.sanitization;
	const instanceSanitization = instanceOptions.sanitization;
	const allowStyles: boolean | undefined = requestSanitization?.allowStyles ?? instanceSanitization?.allowStyles;

	return {
		preset: requestOptions?.sanitization?.preset ?? requestOptions?.sanitizePreset ?? instanceSanitization?.preset ?? instanceOptions.sanitizePreset ?? 'strict',
		preserveTemplateScripts: requestSanitization?.preserveTemplateScripts ?? instanceSanitization?.preserveTemplateScripts,
		templateScriptTypes: requestSanitization?.templateScriptTypes ?? instanceSanitization?.templateScriptTypes,
		allowScripts: requestSanitization?.allowScripts ?? instanceSanitization?.allowScripts,
		allowStyles
	};
};

/**
 * Handles a script response by appending it to the Document HTMLHeadElement
 * Only available in browser environments with DOM support.
 *
 * **Security Warning:** This handler executes arbitrary JavaScript from the server response.
 * Only use with fully trusted content sources. No sanitization is applied to script content.
 * Consider using a Content Security Policy (CSP) nonce for additional protection.
 * @param response The response object from the fetch request.
 * @param options Optional abort signal and CSP resource attributes.
 * @returns A Promise that resolves to void
 */
const handleScript: ResponseHandler<void> = accepting(DefaultContentType.JAVA_SCRIPT, (response, options) => {
	return withObjectURL(response, 'Script', options, ({ document }, objectURL, settle, registerCleanup) => {
		const script = Object.assign(document.createElement('script'), { src: objectURL, type: 'text/javascript', async: true });

		if (options?.nonce) { script.setAttribute('nonce', options.nonce) }

		if (options?.integrity) { script.integrity = options.integrity }

		if (options?.crossOrigin !== undefined) { script.crossOrigin = options.crossOrigin }

		if (options?.referrerPolicy !== undefined) { script.referrerPolicy = options.referrerPolicy }

		const cleanup = (): void => {
			script.onload = null;
			script.onerror = null;
			try { (script.parentNode ?? document.head).removeChild(script) } catch { /* already detached */ }
		};

		registerCleanup(cleanup);

		// Resolve the promise once the script has loaded.
		script.onload = () => settle(() => { cleanup(); return undefined });

		// Reject the promise if the script fails to load.
		script.onerror = () => settle(() => { cleanup(); return undefined }, new Error('Script failed to load'));

		document.head.appendChild(script);
	});
});

/**
 * Handles a CSS response by appending it to the Document HTMLHeadElement.
 * Only available in browser environments with DOM support.
 * @param response The response object from the fetch request.
 * @param options Optional abort signal and CSP resource attributes.
 * @returns A Promise that resolves to the applied stylesheet, removable via its `dispose()` method
 */
const handleCss: ResponseHandler<DisposableStylesheet> = accepting(DefaultContentType.CSS, (response, options) => {
	return withObjectURL(response, 'Stylesheet', options, ({ document }, objectURL, settle, registerCleanup) => {
		const link = Object.assign(document.createElement('link'), { href: objectURL, type: 'text/css', rel: 'stylesheet' });

		if (options?.nonce) { link.setAttribute('nonce', options.nonce) }

		if (options?.integrity) { link.integrity = options.integrity }

		if (options?.crossOrigin !== undefined) { link.crossOrigin = options.crossOrigin }

		if (options?.referrerPolicy !== undefined) { link.referrerPolicy = options.referrerPolicy }

		const cleanup = (): void => {
			link.onload = null;
			link.onerror = null;
			try { (link.parentNode ?? document.head).removeChild(link) } catch { /* already detached */ }
		};

		registerCleanup(cleanup);

		link.onload = () => settle(() => {
			link.onload = null;
			link.onerror = null;
			let disposed = false;
			const dispose = (): void => {
				if (disposed) { return }

				disposed = true;
				disposeStylesheet(link, objectURL);
			};

			return Object.defineProperty(link, 'dispose', { value: dispose }) as DisposableStylesheet;
		}, undefined, true);

		// Remove the link element and reject the promise if the stylesheet fails to load.
		link.onerror = () => settle(() => {
			cleanup();

			return link as DisposableStylesheet;
		}, new Error('Stylesheet load failed'));

		document.head.appendChild(link);
	});
});

/**
 * Removes a stylesheet previously applied by {@link handleCss} and revokes its retained object URL.
 * @param stylesheet The stylesheet link element to remove.
 * @param objectURL The object URL backing the stylesheet.
 */
const disposeStylesheet = (stylesheet: HTMLLinkElement, objectURL: string): void => {
	stylesheet.onload = null;
	stylesheet.onerror = null;

	try { (stylesheet.parentNode ?? stylesheet.ownerDocument?.head)?.removeChild(stylesheet) } catch { /* already detached */ }

	URL.revokeObjectURL(objectURL);
};

/**
 * Handles an image response by creating an object URL and returning an HTMLImageElement.
 * The object URL is revoked once the image is loaded to prevent memory leaks.
 * Only available in a browser environment; Node.js loaders reject promptly.
 * @param response The response object from the fetch request.
 * @param options Optional abort signal and trusted resource attributes.
 * @returns A Promise that resolves to an HTMLImageElement
 */
const handleImage: ResponseHandler<HTMLImageElement> = accepting('image/*', (response, options) => withObjectURL(response, 'Image', options, ({ window }, objectURL, settle, registerCleanup) => {
	const img = new window.Image();

	if (options?.crossOrigin !== undefined) { img.crossOrigin = options.crossOrigin }

	if (options?.referrerPolicy !== undefined) { img.referrerPolicy = options.referrerPolicy }

	const cleanup = (): void => {
		img.onload = null;
		img.onerror = null;
	};

	const processImage = () => {
		cleanup();

		return img;
	};

	registerCleanup(cleanup);

	img.onload = () => settle(processImage);
	img.onerror = () => settle(processImage, new Error('Image failed to load'));

	img.src = objectURL;
}));

/**
 * Handles an XML response.
 * Only available in environments with DOM support.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a Document
 */
const handleXml: ResponseHandler<Document> = accepting(DefaultContentType.XML, async (response) => parseSanitizedDocument(response, 'application/xml'));

/**
 * Handles an HTML response.
 * Only available in environments with DOM support.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a Document
 */
const handleHtml: ResponseHandler<Document> = accepting(DefaultContentType.HTML, async (response) => parseSanitizedDocument(response, 'text/html'));

/**
 * Handles an HTML fragment response.
 * Only available in environments with DOM support.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a DocumentFragment
 */
const handleHtmlFragment: ResponseHandler<DocumentFragment> = accepting(DefaultContentType.HTML, async (response) => {
	return parseFragmentWithPreset(response, 'strict');
});

/**
 * Handles an HTML fragment response, bypassing DOMPurify entirely.
 * Only available in environments with DOM support.
 *
 * **Security Warning:** DOMPurify is bypassed entirely — all content is preserved
 * as-is, including script tags of any type (e.g. `text/javascript`, `text/x-template`,
 * `text/x-jquery-tmpl`), inline event handlers, and `javascript:` URLs.
 * Only use with fully trusted same-origin content. The caller accepts full
 * responsibility for the safety of the HTML by opting in with `sanitizePreset: 'bypass'`.
 *
 * Note: for the narrower case of allowing only `<script>` elements through while still
 * sanitizing everything else (event handlers, `javascript:` URLs, `<iframe>`, etc.), use
 * `sanitization: { allowScripts: true }` instead — DOMPurify supports this natively via
 * `ADD_TAGS`. Full bypass remains necessary only when non-script constructs must also
 * survive unsanitized.
 * @param response The response object from the fetch request.
 * @returns A Promise that resolves to a DocumentFragment
 */
const handleHtmlFragmentBypass: ResponseHandler<DocumentFragment> = accepting(DefaultContentType.HTML, async (response) => {
	return (await env.getContext()).document.createRange().createContextualFragment(await response.text());
});

/**
 * Resolves the HTML handler for a sanitization preset.
	* @param policy The sanitization policy.
 * @returns A response handler for HTML documents.
 */
const getHtmlHandlerForPreset = (policy: SanitizationPreset | SanitizationOptions): ResponseHandler<Document> => {
	const resolvedPolicy = normalizeSanitizationOptions(policy);

	if (resolvedPolicy.preset === 'strict' && !resolvedPolicy.allowScripts && !resolvedPolicy.allowStyles && buildTemplateScriptTypeSet(resolvedPolicy).size === 0) { return handleHtml }

	return accepting(DefaultContentType.HTML, async (response) => parseDocumentWithPreset(response, 'text/html', resolvedPolicy));
};

/**
 * Resolves the XML handler for a sanitization preset.
	* @param policy The sanitization policy.
 * @returns A response handler for XML documents.
 */
const getXmlHandlerForPreset = (policy: SanitizationPreset | SanitizationOptions): ResponseHandler<Document> => {
	const resolvedPolicy = normalizeSanitizationOptions(policy);

	if (resolvedPolicy.preset === 'strict' && !resolvedPolicy.allowScripts && !resolvedPolicy.allowStyles && buildTemplateScriptTypeSet(resolvedPolicy).size === 0) { return handleXml }

	return accepting(DefaultContentType.XML, async (response) => parseDocumentWithPreset(response, 'application/xml', resolvedPolicy));
};

/**
 * Resolves the HTML fragment handler for a sanitization preset.
	* @param policy The sanitization policy.
 * @returns A response handler for HTML fragments.
 */
const getHtmlFragmentHandlerForPreset = (policy: SanitizationPreset | SanitizationOptions): ResponseHandler<DocumentFragment> => {
	const resolvedPolicy = normalizeSanitizationOptions(policy);

	if (resolvedPolicy.preset === 'strict' && !resolvedPolicy.allowScripts && !resolvedPolicy.allowStyles && buildTemplateScriptTypeSet(resolvedPolicy).size === 0) { return handleHtmlFragment }

	if (resolvedPolicy.preset === 'bypass') { return handleHtmlFragmentBypass }

	return accepting(DefaultContentType.HTML, async (response) => parseFragmentWithPreset(response, resolvedPolicy));
};

export {
	handleScript,
	handleCss,
	handleImage,
	handleXml,
	handleHtml,
	handleHtmlFragment,
	handleHtmlFragmentBypass,
	getXmlHandlerForPreset,
	getHtmlHandlerForPreset,
	getHtmlFragmentHandlerForPreset,
	resolveSanitizationOptions
};
