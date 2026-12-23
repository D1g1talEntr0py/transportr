# transportr

[![npm version](https://img.shields.io/npm/v/@d1g1tal/transportr?color=blue)](https://www.npmjs.com/package/@d1g1tal/transportr)
[![npm downloads](https://img.shields.io/npm/dm/@d1g1tal/transportr)](https://www.npmjs.com/package/@d1g1tal/transportr)
[![CI](https://img.shields.io/github/actions/workflow/status/D1g1talEntr0py/transportr/ci.yml?branch=main&label=CI)](https://github.com/D1g1talEntr0py/transportr/actions/workflows/ci.yml)
[![codecov](https://img.shields.io/codecov/c/github/D1g1talEntr0py/transportr?label=coverage)](https://codecov.io/gh/D1g1talEntr0py/transportr)
[![License: MIT](https://img.shields.io/github/license/D1g1talEntr0py/transportr)](https://github.com/D1g1talEntr0py/transportr/blob/main/LICENSE)
[![Node.js](https://img.shields.io/node/v/@d1g1tal/transportr)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

A TypeScript Fetch API wrapper providing type-safe HTTP requests with advanced abort/timeout handling, event-driven architecture, and automatic content-type based response processing.

## Features

- **Type-safe foundations** — Strict TypeScript, branded JSON strings, and typed headers
- **Explicit response types** — `.json<T>()`, `.text()`, `.as(parser)`, and named shortcuts; JSON generics assert a shape, not runtime validation
- **Automatic response handling** — Unchanged content-type decoding, honestly typed `unknown` (JSON, sanitized HTML/XML, PNG images, streams, etc.)
- **Abort & timeout management** — Per-request timeouts, `AbortController` composition, and `abortAll()` for cleanup
- **Event-driven** — Global and instance-level lifecycle events (`configured`, `success`, `error`, `complete`, `all-complete`)
- **Retry logic** — Configurable retry with exponential backoff, `Retry-After` support, instant abort cancellation, and method/status filtering
- **Request deduplication** — Tenant-isolated in-flight GET/HEAD request sharing
- **Lifecycle hooks** — `beforeRequest`, `afterResponse`, `beforeError` hooks with full method parity across raw, convenience, and streaming APIs
- **XSRF/CSRF protection** — Automatic same-origin cookie-to-header token injection with cross-origin safeguards
- **HTML selectors** — Extract specific elements with `DomTransportr` from `/dom`
- **FormData auto-detection** — Automatically handles FormData, Blob, ArrayBuffer, and stream bodies with Node.js half-duplex streaming support
- **Streaming** — `/stream` SSE/NDJSON parsers and lazy root shortcuts, with configurable byte limits per event/record
- **Progress tracking** — Download and upload progress callbacks with loaded/total/percentage
- **Fetch injection** — Custom `fetch` implementation support for SSR frameworks and test environments
- **Safe results** — Standalone `safe(promiseLike)` returns `Result<T>` tuples for initial settlement
- **Concurrent helpers** — `Transportr.all()` and `Transportr.race()` with auto-abort for race losers

## Why Transportr?

Error diagnostics capture at most 64 KiB by default (`maxErrorBodyBytes`) and preserve only a complete UTF-8 prefix when truncation is required. Set it to `0` to capture no bytes. SSE events and NDJSON records are bounded to **1 MiB (1,048,576 bytes)** by default (`maxStreamRecordBytes`); oversized records are rejected and their readers are cancelled. Both options require finite, non-negative safe integers, and `0` means no bytes are allowed for that operation.

The HTTP client space in JavaScript/TypeScript is crowded. Here's where Transportr fits and why it may be the right choice for your project.

The enforced size budget is **12,000 gzip bytes for the initial static ESM graph**, used by explicit JSON calls such as `getJson()` and `.json()`; the original 8,000-byte target was not achieved. Automatic `get()` also lazily loads the MIME resolver/cache and media-type modules, even for JSON: those are extra bytes, but not DOM/sanitizer/stream code. `pnpm size` builds minified output and sums separately gzipped (level 9) assets in the root's static import graph, without consumer tree-shaking. It reports lazy assets, root-reachable totals, `/dom`, `/stream`, and self-contained IIFEs separately. The limit is not a cumulative automatic-request or combined-build size claim. There is no IIFE size gate.

### Common HTTP Client Features

HTTP clients commonly provide:

- JSON body serialization + parsing
- Error on non-2xx responses
- Request timeout
- Base URL configuration
- TypeScript types

If you only need those basics, a smaller-scope client may be a good fit.

### What Transportr Adds

#### 1. Content-Type-Aware Response Handling

Plain requests decode by response `Content-Type` and return `unknown`. Explicit parsers choose the decoder and its TypeScript result; DOM conveniences live in `/dom`:

```typescript
import { Transportr } from '@d1g1tal/transportr';
import { DomTransportr } from '@d1g1tal/transportr/dom';

const api = new Transportr('https://example.com');
const web = new DomTransportr('https://example.com');

// Json | undefined — explicitly parsed as JSON
const data = await api.getJson('/api/users');

// unknown — text/html still produces a sanitized Document, loading DOM code lazily
const automatic = await api.get('/page');

// Document — explicit, sanitized HTML/XML
const page = await web.getHtml('/page');
const feed = await web.getXml('/feed.xml');

// DocumentFragment — isolated fragment, no full document
const fragment = await web.getHtmlFragment('/partial');

// Explicit, browser-only execution — trusted sources only
await web.getScript('https://cdn.example.com/widget.js');

// DisposableStylesheet — stays applied until disposed
const theme = await web.getStylesheet('https://cdn.example.com/theme.css');
theme.dispose();

// HTMLImageElement in a browser
const img = await web.getImage('/assets/photo.webp');

// ReadableStream<Uint8Array> | null — consume or cancel the unread body
const stream = await api.getStream('/export/data.csv');
await stream?.cancel();
```

Automatic values must be narrowed before use. Explicit JSON generics are caller assertions, not schema validation; use a validating `.as()` parser when data must be checked.

#### 2. Automatic DOMPurify Sanitization

`DomTransportr.getHtml()`, `getXml()`, and `getHtmlFragment()` sanitize the response through **DOMPurify before the returned DOM is parsed**. Plain HTML/XML auto-dispatch also retains strict sanitization.

Sanitization happens at the network boundary before parsed content is exposed to your application.

`getHtml()` sanitizes and parses the full document, including allowed `<head>` content alongside `<body>`; the sanitization policy still applies. `getXml()` preserves safe XML elements and namespaces. `getHtmlFragment()` returns a `DocumentFragment` without document-wrapper elements (`<html>`, `<head>`, `<body>`).

Use `sanitizePreset` to pick a common behavior without learning DOMPurify internals:

```typescript
// Default behavior (safe): strict DOMPurify sanitization
await web.getHtml('/page', { sanitizePreset: 'strict' });

// Balanced preset for common compatibility cases
await web.getHtmlFragment('/partial', { sanitizePreset: 'balanced' });

// Relaxed preset for more permissive legacy-compatible markup
await web.getHtmlFragment('/partial', { sanitizePreset: 'relaxed' });

// Trusted content only: bypass sanitization entirely
await web.getHtmlFragment('/legacy-template', { sanitizePreset: 'bypass' });
```

When you need to preserve inert template scripts without disabling sanitization for everything else, use `sanitization` instead of `bypass`:

```typescript
// Preserve common inert template script types such as text/x-jquery-tmpl
await web.getHtmlFragment('/legacy-template', {
	sanitization: {
		preserveTemplateScripts: true
	}
});

// Preserve an application-specific inert script type as well
await web.getHtmlFragment('/legacy-template', {
	sanitization: {
		preserveTemplateScripts: true,
		templateScriptTypes: [ 'text/x-my-template' ]
	}
});
```

Use `sanitizePreset: 'bypass'` only when the entire response is trusted and you intentionally want to keep executable scripts, inline handlers, and `javascript:` URLs.

When you need finer control, `sanitization` also supports granular allowances:

```typescript
await web.getHtml('/page', {
	sanitization: {
		allowScripts: true,
		allowStyles: true
	}
});
```

`allowScripts` preserves JavaScript constructs while still letting DOMPurify sanitize everything else. That includes:

- `<script>` tags, including template script tags
- inline event handlers such as `onclick`
- `javascript:` URLs

`allowStyles` separately preserves stylesheet markup:

- `<link rel="stylesheet">` tags only
- `<style>` tags
- inline `style="..."` attributes

Important: `allowStyles` preserves raw CSS. It does not sanitize CSS inside `<style>` tags or CSS declarations inside inline `style` attributes.

Use `allowScripts` when you want to preserve JavaScript constructs but still keep DOMPurify active for unrelated markup.

Use `sanitizePreset: 'bypass'` only when you want to skip sanitization entirely.

In short:

- `allowScripts`: preserve JavaScript, still sanitize unrelated markup
- `sanitizePreset: 'bypass'`: preserve everything, sanitize nothing

#### 3. HTML Selector Extraction

Fetch a page and get back exactly the element you want, not the whole document:

```typescript
// Element | null
const nav = await web.getHtml('/page', {}, 'nav.main');
const price = await web.getHtmlFragment('/product', {}, '.price');
```

Useful for partial page loading, widget hydration, and scraping structured content without a separate HTML parsing step.

#### 4. Script & Stylesheet Injection with Cleanup

`getScript()` and `getStylesheet()` use `URL.createObjectURL()` to inject remote assets. Script URLs are revoked after load/error. A successful stylesheet is returned as its `HTMLLinkElement` with a `dispose()` method and retains its object URL while applied; call `dispose()` to remove it and revoke the URL:

```typescript
await web.getScript('https://partner.example.com/sdk.js');
const theme = await web.getStylesheet('https://cdn.example.com/theme.css');
// Later, when the theme is no longer needed
theme.dispose();
```

This supports micro-frontend loaders and dynamic plugin systems without automatic execution of ordinary JS/CSS responses.

#### 5. Full Lifecycle Event System

Transportr has a two-tier event system (global + per-instance) with a defined lifecycle:

```
configured → success | error | aborted | timeout → complete → all-complete
```

Register handlers globally (across all instances) or per-instance:

```typescript
// All requests, all instances
Transportr.register(Transportr.RequestEvent.SUCCESS, (event, data) => {
	console.log('Response result:', data); // unknown: depends on request mode and parser
});

// Just this instance
api.register(Transportr.RequestEvent.TIMEOUT, (event, error) => {
	toast.error('Request timed out');
});
```

ky has hooks. ofetch has hooks. Neither has a persistent, named event system you can subscribe to and unsubscribe from independently.

#### 6. Request Deduplication

Eligible in-flight GET/HEAD requests with `credentials: 'omit'` share a single fetch. Each caller's decoder receives a cloned `Response`:

```typescript
// Only one network request — both get independent Response clones
const [a, b] = await Promise.all([
	api.get('/config', { dedupe: true, credentials: 'omit' }),
	api.get('/config', { dedupe: true, credentials: 'omit' }),
]);
```

This is commonly left to userland caching or state management. Transportr makes it a first-class option.

#### 7. `abortAll()` for Clean Teardown

Cancel every in-flight request across all instances in one call:

```typescript
// Route change, unmount, logout — kill everything
Transportr.abortAll();
```

Useful in SPAs for route transitions or session expiry. ky and ofetch require manual `AbortController` management per-request.

#### 8. Structured Hook Layers

Hooks run in a deterministic order: **global → instance → per-request**. This lets you separate concerns cleanly:

```typescript
Transportr.addHooks({ beforeRequest: [addRequestId] });  // Always runs
api.addHooks({ afterResponse: [logLatency] });            // Runs for this API
await api.get('/data', { hooks: { beforeError: [notify] } }); // Only this call
```

### Feature Comparison

Built-in API overview, not a performance or bundle-size comparison; third-party extensions can add capabilities.

| Feature | transportr | ky | ofetch | wretch | axios |
|---------|:----------:|:--:|:------:|:------:|:-----:|
| JSON request/response | ✅ | ✅ | ✅ | ✅ | ✅ |
| TypeScript (first-class) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Timeout | ✅ | ✅ | ✅ | ✅ | ✅ |
| Retry with backoff | ✅ | ✅ | ✅ | ✅ | ⚠️ plugin |
| SSE / NDJSON streaming | ✅ `/stream` + lazy shortcuts | ❌ | ❌ | ❌ | ❌ |
| Download / upload progress | ✅ | ✅ | ❌ | ⚠️ addon | ✅ |
| Safe result tuples | ✅ `safe()` | ❌ | ❌ | ❌ | ❌ |
| Concurrent helpers with auto-abort | ✅ | ❌ | ❌ | ❌ | ❌ |
| Request deduplication | ✅ | ❌ | ❌ | ⚠️ middleware | ❌ |
| Abort all in-flight | ✅ | ❌ | ❌ | ❌ | ❌ |
| Lifecycle event system | ✅ | ❌ | ❌ | ❌ | ❌ |
| HTML response → `Document` | ✅ lazy auto / explicit `/dom` | ❌ | ❌ | ❌ | ❌ |
| XML response → `Document` | ✅ lazy auto / explicit `/dom` | ❌ | ❌ | ❌ | ❌ |
| HTML fragment with selector | ✅ `/dom` | ❌ | ❌ | ❌ | ❌ |
| Auto DOMPurify sanitization | ✅ | ❌ | ❌ | ❌ | ❌ |
| Script injection + cleanup | ✅ explicit `/dom` only | ❌ | ❌ | ❌ | ❌ |
| Stylesheet injection + cleanup | ✅ explicit `/dom` only | ❌ | ❌ | ❌ | ❌ |
| Image → `HTMLImageElement` | ✅ PNG auto / explicit `/dom` | ❌ | ❌ | ❌ | ❌ |
| XSRF/CSRF protection | ✅ | ❌ | ❌ | ❌ | ✅ |
| `beforeRequest` hooks | ✅ | ✅ | ✅ | ✅ | ✅ |
| `afterResponse` hooks | ✅ | ✅ | ✅ | ✅ | ✅ |
| Global + instance hook layers | ✅ | ❌ | ❌ | ❌ | ❌ |
| Branded JSON types | ✅ | ❌ | ❌ | ❌ | ❌ |
| Custom content-type handlers | ✅ | ❌ | ❌ | ❌ | ❌ |

### When to Choose Transportr

**Choose Transportr if you are building:**

- A **micro-frontend loader** that fetches and injects remote scripts or stylesheets
- An **SSR/ISR application** that fetches HTML partials and extracts fragments server-side
- A **content aggregator** that deals with mixed response types (JSON, HTML, XML, images)
- A **dashboard or scraper** that parses HTML with CSS selectors and needs built-in sanitization
- An application where **abort-all on route change** or **request deduplication** are requirements
- A project that wants **typed lifecycle events** rather than ad-hoc error handling

**Choose ky or ofetch if you are building:**

- A pure JSON API client where bundle size is the primary constraint
- A project that has no DOM-manipulation requirements
- A project that already has its own event/observability layer

## Requirements

- **Node.js** ≥ 24.0.0 for the package core, or a modern browser with native [Fetch API](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API), `EventTarget`, and abort-signal composition support. CI covers Node 24 and 26.
- `jsdom` ≥ 30 is an **optional peer dependency** for Node-side HTML/XML parsing, not JSON requests. Check the selected jsdom version's engines: jsdom 31 requires Node 24.15.0+ on the 24.x line, or Node 26+. Its DOM context stays private; Transportr does not install `window`, `document`, or DOM constructors on Node globals.
- Element loaders (`DomTransportr.getScript()`, `getStylesheet()`, `getImage()`, and their parser factories) require a real browser and reject outside it. Installing jsdom does not enable Node subresource loading; automatic PNG loading has the same limitation.

```bash
# Optional, for Node HTML/XML parsing:
pnpm add jsdom
```

## Installation

```bash
# With pnpm:
pnpm add @d1g1tal/transportr

# Or with npm:
npm install @d1g1tal/transportr

# Or with yarn
yarn add @d1g1tal/transportr
```

## Quick Start

The main module provides the core client and automatic decoding. Import `/dom` for DOM conveniences or `/stream` for explicit SSE/NDJSON parsers. The constant submodules (`RequestHeader`, `ContentType`, etc.) are optional; plain strings also work.

Out of the box, every instance defaults to:
- `Content-Type: application/json; charset=utf-8`
- `Accept: application/json; charset=utf-8`
- `timeout`: 30 000 ms
- `cache`: `no-store`
- `credentials`: `same-origin`
- `mode`: `cors`

```typescript
import { Transportr } from '@d1g1tal/transportr';

interface User { id: number; name: string; }
const api = new Transportr('https://api.example.com');

// Explicit JSON — User | undefined; the generic asserts a shape, it does not validate it
const user = await api.get('/users/1').json<User>();
const data = await api.getJson<User>('/users/1'); // Named shortcut

// POST with JSON body — automatically serialized, no Content-Type needed
const created = await api.post('/users', { name: 'Alice' }).json<User>();

// GET with search params
const results = await api.getJson('/search', { searchParams: { q: 'term', page: 1 } });

// Automatic decoding is unchanged, but its type is unknown
const automatic = await api.get('/users/1');

// Plain strings work anywhere — constants are just for convenience
const api2 = new Transportr('https://api.example.com', {
	headers: { 'authorization': 'Bearer token', 'accept-language': 'en-US' }
});
```

Public types (options, hooks, results, streams, events) are exported from the package root:

```typescript
import type { RequestOptions, HookOptions, ResponsePromise, ResponseHandler, Result, ServerSentEvent, DisposableStylesheet } from '@d1g1tal/transportr';
```

## Browser / CDN Usage

Package imports are ESM. Browser dependencies are bundled into the distributed modules; `jsdom` is not needed in a browser. **Serve the complete `dist` directory**, preserving relative paths, including hashed shared and lazy chunks; copying only `transportr.js` is not sufficient. Pin all CDN URLs to the same published version.

The root ESM entry loads DOM handlers on first automatic HTML/XML/PNG use; HTML/XML sanitization also loads DOMPurify. JSON decoding does not load either. The first load adds latency. A failed DOM-module load or an abort while waiting rejects through the request error lifecycle and cancels the body; it never returns unsanitized markup or a text fallback. Later calls may retry loading, but the module loader can retain failures. Serve chunks with valid JavaScript MIME types, CORS, and CSP permissions.

Explicit JSON calls use the initial static graph. Automatic content-type selection also loads the MIME resolver/cache and media-type chunks; a plain `get('/json')` is not a static-graph-only request.

### With an import map (recommended)

An [import map](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/importmap) mirrors the package's named submodule exports and keeps your code identical to the Node.js form — use bare specifiers exactly as you would in a bundled project:

```html
<script type="importmap">
{
  "imports": {
    "@d1g1tal/transportr": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/transportr.js",
    "@d1g1tal/transportr/dom": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/dom.js",
    "@d1g1tal/transportr/stream": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/stream.js",
    "@d1g1tal/transportr/request-header": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/request-header.js",
    "@d1g1tal/transportr/request-method": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/request-method.js",
    "@d1g1tal/transportr/content-type": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/content-type.js",
    "@d1g1tal/transportr/response-header": "https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/response-header.js"
  }
}
</script>

<script type="module">
	import { Transportr } from '@d1g1tal/transportr';
	import { RequestHeader } from '@d1g1tal/transportr/request-header';
	import { RequestMethod } from '@d1g1tal/transportr/request-method';
	import { ContentType } from '@d1g1tal/transportr/content-type';
	import { ResponseHeader } from '@d1g1tal/transportr/response-header';

	const api = new Transportr('https://api.example.com', {
		headers: {
			[RequestHeader.AUTHORIZATION]: 'Bearer token',
			[RequestHeader.ACCEPT]: ContentType.JSON
		}
	});

	const data = await api.getJson('/users/1');
	console.log(data);
</script>
```

### Without an import map

Use the distributed entry URLs directly; their relative imports still need the rest of `dist`:

```html
<script type="module">
	import { Transportr } from 'https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/transportr.js';
	import { RequestHeader } from 'https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/request-header.js';
	import { ContentType } from 'https://cdn.jsdelivr.net/npm/@d1g1tal/transportr/dist/content-type.js';

	const api = new Transportr('https://api.example.com', {
		headers: {
			[RequestHeader.AUTHORIZATION]: 'Bearer token',
			[RequestHeader.ACCEPT]: ContentType.JSON
		}
	});

	const data = await api.getJson('/users/1');
	console.log(data);
</script>
```

Import maps do not lower the library's runtime API requirements.

### Classic scripts (IIFE)

Each `dist/iife/*.js` output is self-contained and exposes its named globals synchronously when the classic script finishes executing. The root IIFE also inlines DOM support and DOMPurify; there is no lightweight IIFE, companion loader, or IIFE size gate.

| Build | Globals |
|---|---|
| `dist/iife/transportr.js` | `Transportr`, `isHttpError`, `safe` |
| `dist/iife/dom.js` | `DomTransportr`, `html`, `fragment`, `xml`, `script`, `stylesheet`, `image` |
| `dist/iife/stream.js` | `sse`, `ndjson` |

```html
<script src="/vendor/transportr/dist/iife/transportr.js"></script>
<script>
	const api = new Transportr('https://api.example.com'); // Available immediately
	api.getJson('/users/1').then(console.log);
</script>
```

Prefer one build per page: choose the DOM IIFE instead of the root IIFE when you need `DomTransportr`. Each contains its own core state; loading root and DOM IIFEs together does **not** share hooks, events, the handler registry, or `abortAll()`. Use ESM imports when entries must share the root class and globals. Classic scripts still require modern browser APIs.

## Migrating from v5 to v6

Automatic content-type decoding keeps its runtime values; explicit parser selection now determines static types. The table also includes the compatibility changes carried forward from pre-v6 stabilization.

| v5 usage / assumption | v6 migration |
|---|---|
| `api.get<T>(path)` and generic automatic body verbs | `api.get(path).json<T>()` / `api.getJson<T>(path)`, or `api.post(path, body).json<T>()`. Plain automatic results are `unknown`; JSON may be `undefined` for empty/204/205 responses. |
| `api.get(options)` or `api.getJson(options)` | `api.get(undefined, options)` / `api.getJson(undefined, options)`. Request paths are strings or `undefined`. |
| Shifted body arguments, e.g. `api.post(body, options)` | `api.post(undefined, body, options)`. To omit a body but supply options, use `api.delete(path, undefined, options)`. |
| Request `unwrap` option or instance `unwrap` API | Removed. Use `safe(api.get(path).json<T>())`; it only captures initial promise settlement. |
| DOM conveniences on root `Transportr` | Import `DomTransportr` from `/dom`, or select `/dom` parsers with `.as()`. Plain HTML/XML/PNG auto-dispatch still works without importing `/dom`. |
| Every request result is `instanceof Promise` | `get`/`post`/`put`/`patch`/`delete` return `ResponsePromise`, a `PromiseLike<unknown>`. Parser methods return native promises; select first, then use `Promise.resolve()` if a native promise is required. |
| Synchronous `configured` on body-decoding calls | Chained methods and their delegates configure on the next microtask. Select one parser synchronously; `.then`, `.catch`, or `.finally` locks automatic selection if no parser was chosen. Second/late parser calls throw `TypeError`. |
| Closed response-body types in shared success handlers | Success payloads are `unknown`; narrow them. `ResponseHandler<T>` can return arbitrary parser results and has optional `accept` metadata. |
| Package imports via `@d1g1tal/transportr/iife/*` | The `./iife/*` export is removed. Use ESM exports, or serve `dist/iife/*.js` as classic scripts. Do not combine root/DOM IIFEs expecting shared state. |
| Ordinary JavaScript/CSS responses execute | Automatic requests never execute scripts or inject CSS. Use trusted, explicit `/dom` `getScript()` / `getStylesheet()` or `script()` / `stylesheet()` parsers. |
| Unbounded SSE/NDJSON records | Default cap: 1 MiB per event/record. Named helpers use `maxStreamRecordBytes`; parser factories use `maxRecordBytes`. |
| Element loaders work in Node/jsdom | Script, stylesheet, and image loaders reject outside a browser. Optional jsdom supports parsing only and no longer leaks DOM globals. |
| XSRF tokens sent cross-origin by default | When enabled, XSRF is same-origin by default and disabled with `credentials: 'omit'`; trusted cross-origin use requires `allowCrossOrigin: true`. |
| Dedupe with implicit/default credentials | Sharing requires `credentials: 'omit'`; identity-bearing headers remain part of the key. |
| `abortAll()` failure is status 500 with a string cause | It now produces `HttpError` status **499** with a `DOMException` (`AbortError`) cause; same-tick deferred requests are also cancelled. |
| Node.js 22 | Minimum Node.js is **24.0.0**; optional jsdom may require a newer 24.x patch. |

## Migrating from v2

v3.0 contains breaking renames plus new features. The renames are all find-and-replace — no behavior changed.

### Submodule paths & exported symbols

| Before (v2) | After (v3) |
|---|---|
| `@d1g1tal/transportr/headers` | `@d1g1tal/transportr/request-header` |
| `@d1g1tal/transportr/methods` | `@d1g1tal/transportr/request-method` |
| `@d1g1tal/transportr/media-types` | `@d1g1tal/transportr/content-type` |
| `@d1g1tal/transportr/response-headers` | `@d1g1tal/transportr/response-header` |
| `HttpRequestHeader` | `RequestHeader` |
| `HttpRequestMethod` | `RequestMethod` |
| `HttpMediaType` | `ContentType` |
| `HttpResponseHeader` | `ResponseHeader` |

### Static properties on `Transportr`

| Before (v2) | After (v3) |
|---|---|
| `Transportr.RequestEvents` | `Transportr.RequestEvent` |
| `Transportr.RequestModes` | `Transportr.RequestMode` |
| `Transportr.RequestPriorities` | `Transportr.RequestPriority` |
| `Transportr.RedirectPolicies` | `Transportr.RedirectPolicy` |

### New in v3

- **Streaming responses** — `getEventStream()` returns an `AsyncIterable<ServerSentEvent>` for SSE endpoints; `getJsonStream<T>()` returns an `AsyncIterable<T>` for NDJSON feeds.
- **Progress tracking** — `onDownloadProgress` and `onUploadProgress` callbacks in request options provide `{ loaded, total, percentage }` updates.
- **Safe results** — Result tuples were introduced in v3; in v6 use `safe(request)` instead of the former `unwrap` option.
- **Concurrent helpers** — `Transportr.all()` for parallel requests; `Transportr.race()` races requests and auto-aborts the losers.
- **Typed events** — `register()` now narrows the event data type based on the event name.

## API

### Constructor

```text
new Transportr(url?: URL | string | RequestOptions, options?: RequestOptions)
```

Creates a new instance. When `url` is omitted, defaults to the origin captured from `globalThis.location` at module load, or `http://localhost` when unavailable. Prefer an explicit base URL in Node.

```typescript
// With base URL
const api = new Transportr('https://api.example.com/v2');

// With URL and default options
const api = new Transportr('https://api.example.com', {
	timeout: 10000,
	headers: { 'Authorization': 'Bearer token' }
});

// With options only (uses current origin)
const api = new Transportr({ timeout: 5000 });
```

### Updating Instance Options

Update any option that was set at construction time, without creating a new instance. `configure()` accepts the same shape as the constructor options. Headers and searchParams are **merged** onto existing defaults; all other options **overwrite** the current value; hooks are appended.

```typescript
const api = new Transportr('https://api.example.com', {
	timeout: 30000,
	credentials: 'same-origin'
});

// After login — inject auth token and tighten timeout
api.configure({
	timeout: 10000,
	credentials: 'include',
	headers: { 'Authorization': `Bearer ${token}` }
});

// Add default search params for all subsequent requests
api.configure({ searchParams: { version: '2', locale: 'en' } });

// Chainable
api
	.configure({ timeout: 5000 })
	.configure({ headers: { 'X-Tenant': 'acme' } })
	.addHooks({ beforeRequest: [logHook] });
```

### Request Methods

Each core request method has **one fixed positional signature**. Paths are `string | undefined`; use `undefined` (or `''`) to keep the base URL. Options and bodies never shift into the path position, and non-string paths reject with `TypeError`.

| Method | Returns |
|--------|---------|
| `get(path?, options?)` | `ResponsePromise` — automatic body is `unknown` |
| `post(path?, body?, options?)` | `ResponsePromise` |
| `put(path?, body?, options?)` | `ResponsePromise` |
| `patch(path?, body?, options?)` | `ResponsePromise` |
| `delete(path?, body?, options?)` | `ResponsePromise` |
| `head(path?, options?)` | `Promise<unknown>` — unchanged automatic body decoding, not a raw response |
| `options(path?, options?)` | `Promise<string[] \| undefined>` — methods from `Allow`, or `undefined` if absent |
| `request<T = unknown>(path?, options?)` | `Promise<DisposableResponse<T>>` — raw response; caller owns the body |

```typescript
await api.get(undefined, { searchParams: { page: 1 } });
await api.post(undefined, { name: 'Alice' }, { timeout: 5000 }).json<User>();
await api.delete('/users/1', undefined, { timeout: 5000 });
```

### ResponsePromise and Parser Selection

`ResponsePromise` is `PromiseLike<unknown>`, **not `instanceof Promise`**. It supports `await`, `.then()`, `.catch()`, and `.finally()`. Parser methods return native promises with the following resolved values:

| Parser | Resolved value |
|---|---|
| `.json<T = Json>()` | `T \| undefined` |
| `.text()` | `string` |
| `.blob()` | `Blob` |
| `.arrayBuffer()` | `ArrayBuffer` |
| `.stream()` | `ReadableStream<Uint8Array> \| null` |
| `.as<T>(parser)` | `T`, inferred from the parser |

```typescript
const user = await api.get('/users/1').json<User>();
const message = await api.post('/messages', { text: 'Hello' }).text();
const length = await api.get('/readme').as(async (response) => (await response.text()).length);
```

- `get`/`post`/`put`/`patch`/`delete` queue execution for the **next microtask**, even if never awaited. Their `configured` event is deferred too, including conveniences that delegate to them. `head`, `options`, `request`, and the named parsed-stream helpers begin configuration synchronously.
- Choose one parser **synchronously, before that microtask and before observing the pending result**. Calling `.then()`, `.catch()`, or `.finally()` immediately locks the existing selection, choosing automatic decoding when no parser was selected. Choose before handing the result to `await`, `safe()`, or other promise consumers.
- A second or late parser call throws `TypeError` synchronously; waiting until headers arrive is too late. Each pending object has one logical request, one decoder, and one shared result promise. Repeated observation never refetches or rereads the body; configured retries still apply.
- Parser `accept` metadata overrides instance/request `Accept` headers before configuration and hooks, just like named shortcuts. `beforeRequest` hooks can still override the header; parsers without metadata keep the normal headers.
- `.json<T>()` parses JSON regardless of the response `Content-Type`. Empty/whitespace-only bodies and 204/205 return `undefined`; invalid JSON fails through the error lifecycle, not a fallback decoder. **`T` is an assertion, not runtime schema validation**, including `getJson<T>()` and the `response.json()` type from `request<T>()`. Validate in a custom `.as()` parser when needed.

Without an explicit parser, content-type dispatch is unchanged:

| Response | Automatic value (statically `unknown`) |
|---|---|
| `application/json`, `*+json` | Parsed JSON; empty JSON is `undefined` |
| `text/html` | Lazily parsed, sanitized `Document` |
| `application/xml`, `*+xml` | Lazily parsed, sanitized `Document` |
| `image/png` | Lazily loaded `HTMLImageElement` (browser only) |
| `application/octet-stream` | `ReadableStream<Uint8Array> \| null` |
| Other supported `text/*` | String; JS/CSS text is not executed or injected |
| Missing, malformed, unsupported content type, or automatic 204/205 | `undefined`; unread body is cancelled |

Registered handlers retain priority over built-ins. Registry-selected values remain `unknown`.

### Typed Response Methods

These root shortcuts have one signature each. Returns below are the resolved values of their promises.

| Method | Resolved value | Accept Header |
|--------|---------|---------------|
| `getJson<T = Json>(path?, options?)` | `T \| undefined` | `application/json` |
| `getText(path?, options?)` | `string` | `text/plain` |
| `getBlob(path?, options?)` | `Blob` | `application/octet-stream` |
| `getBuffer(path?, options?)` | `ArrayBuffer` | `application/octet-stream` |
| `getStream(path?, options?)` | `ReadableStream<Uint8Array> \| null` | `application/octet-stream` |
| `getEventStream(path?, options?)` | `DisposableAsyncIterable<ServerSentEvent>` | `text/event-stream` |
| `getJsonStream<T = Json>(path?, options?)` | `DisposableAsyncIterable<T>` | `application/x-ndjson` |

`getJson`, `getText`, `getBlob`, `getBuffer`, and `getStream` delegate to the corresponding chain parser. The two parsed-stream shortcuts load `/stream` lazily and retain ownership until iteration or disposal ends; see [Streaming](#streaming).

### DOM Entry (`/dom`)

```typescript
import { DomTransportr, html, fragment, xml } from '@d1g1tal/transportr/dom';

const web = new DomTransportr('https://example.com', {
	sanitization: { preset: 'balanced' }
});
const page = await web.getHtml('/page');
const main = await web.getHtml('/page', {}, '#main');
const partial = await api.get('/partial').as(fragment('balanced'));
const document = await api.get('/page').as(html());
const feed = await api.get('/feed.xml').as(xml());
```

`DomTransportr` extends the root class. **ESM** root and `/dom` imports share global hooks, events, the content-type registry, dedupe, and `abortAll()`; importing `/dom` does not change the registry. Its inherited automatic decoding is unchanged.

| DOM method | Resolved value without a selector | Explicit parser / Accept |
|---|---|---|
| `getHtml(path?, options?, selector?)` | `Document` | `html(policy?)` / `text/html` |
| `getHtmlFragment(path?, options?, selector?)` | `DocumentFragment` | `fragment(policy?)` / `text/html` |
| `getXml(path?, options?)` | `Document` | `xml(policy?)` / `application/xml` |
| `getScript(path?, options?)` | `void` | `script()` / `text/javascript` |
| `getStylesheet(path?, options?)` | `DisposableStylesheet` | `stylesheet()` / `text/css` |
| `getImage(path?, options?)` | `HTMLImageElement` | `image()` / `image/*` |

Only `getHtml` and `getHtmlFragment` retain two selector overloads each: a nonempty selector returns `Element | null`, an empty selector returns the whole document/fragment, and a dynamic `string` selector includes both possibilities. All other methods have one signature.

Parser factories work with `.as()` on any core body verb. `html`, `fragment`, and `xml` accept a preset or policy, defaulting to strict; their policy is explicit, not inherited from request options. DOM conveniences merge request/instance policies (request `sanitization.preset` → request `sanitizePreset` → instance equivalents → strict). Automatic HTML/XML dispatch retains its strict policy. `script`, `stylesheet`, and `image` require a browser; script/CSS execution is explicit and for trusted sources only.

### Request Options

Selected options are shown below; import `RequestOptions` for the complete method/body-discriminated type.

```typescript
type RequestOptions = {
	headers?: RequestHeaders;
	searchParams?: URLSearchParams | string | Record<string, string | number | boolean>;
	timeout?: number;              // Default: 30000ms
	global?: boolean;              // Emit global events (default: true)
	body?: BodyInit | JsonObject;  // Passed as the second argument to body methods
	retry?: number | RetryOptions;
	dedupe?: boolean;              // Share eligible GET/HEAD requests with credentials: 'omit'
	xsrf?: boolean | XsrfOptions;
	hooks?: HookOptions;
	captureErrorBody?: boolean;    // Default: true
	maxErrorBodyBytes?: number;    // Default: 65536
	maxStreamRecordBytes?: number; // Default: 1048576 for named stream helpers
	elementAttributes?: ElementAttributes; // Trusted attributes for DOM loaders
	sanitizePreset?: 'strict' | 'balanced' | 'relaxed' | 'bypass';
	sanitization?: {
		preset?: 'strict' | 'balanced' | 'relaxed' | 'bypass';
		preserveTemplateScripts?: boolean;
		templateScriptTypes?: string[];
		allowScripts?: boolean;
		allowStyles?: boolean;
	};
	onDownloadProgress?: (progress: TransferStatus) => void;
	onUploadProgress?: (progress: TransferStatus) => void;
	// ...all standard RequestInit properties (cache, credentials, mode, etc.)
};
```

### Retry

```typescript
// Simple: retry up to 3 times with default settings
await api.get('/data', { retry: 3 });

// Advanced configuration
await api.get('/data', {
	retry: {
		limit: 3,
		statusCodes: [408, 413, 429, 500, 502, 503, 504],
		methods: ['GET', 'PUT', 'HEAD', 'DELETE', 'OPTIONS'],
		delay: 300,        // ms before first retry
		backoffFactor: 2   // exponential backoff multiplier
	}
});
```

`Retry-After` accepts an integer number of seconds or an HTTP date. A valid delay that exceeds the configured timeout or the platform timer range is honored by stopping retries rather than retrying early. The default policy retries `413` only for methods in the default idempotent method list; POST is not retried for `413` unless its method is explicitly allowed. Retry counts and delays must be finite, non-negative values within the supported timer range.

Retries never replay a caller-owned `ReadableStream`, because Fetch request streams are one-shot. A stream request with retry enabled is sent once and fails without attempting to submit a consumed body again. Use a fresh request with a new stream when the application can safely replay the upload; buffered bodies such as `Blob`, byte views, and serialized JSON remain retryable when their method and status policy allow it.

### Request Deduplication

With `dedupe: true` and **`credentials: 'omit'`**, eligible identical in-flight GET/HEAD requests share a single fetch call. Each consumer's decoder receives a cloned response. Effective identity-bearing headers are included in the key; default `same-origin` or `include` credentials do not dedupe.

```typescript
// Only one fetch call is made
const [a, b] = await Promise.all([
	api.get('/data', { dedupe: true, credentials: 'omit' }),
	api.get('/data', { dedupe: true, credentials: 'omit' })
]);
```

`request()` and the named parsed-stream helpers retain operation ownership after acquisition. Consume/cancel their body or call `dispose()` when abandoning them; chained streams have different ownership (see [Streaming](#streaming)). `api.abortAll()` cancels only operations created by that instance; `Transportr.abortAll()` cancels all active operations.

### Lifecycle Hooks

Hooks run in order: global → instance → per-request. `global: false` suppresses global event publication, **not global hooks**.

```typescript
// Global hooks (all instances)
Transportr.addHooks({
	beforeRequest: [async (options, url) => {
		const headers = new Headers(options.headers);
		headers.set('X-Request-ID', crypto.randomUUID());
		return { ...options, headers };
	}],
	afterResponse: [async (response, options) => response],
	beforeError: [(error) => error]
});

// Instance hooks
api.addHooks({
	afterResponse: [async (response) => {
		console.log(`Response: ${response.status}`);
		return response;
	}]
});

// Per-request hooks
await api.get('/data', {
	hooks: { beforeRequest: [async (opts) => opts] }
});
```

### Events

```typescript
// Global events (all instances)
const globalReg = Transportr.register(Transportr.RequestEvent.SUCCESS, (event, data) => {
	console.log('Request succeeded:', data);
});

// Instance events
const instanceReg = api.register(Transportr.RequestEvent.ERROR, (event, error) => {
	console.error('Request failed:', error);
});

// Unregister
api.unregister(instanceReg);       // boolean: whether the registration was removed
Transportr.unregister(globalReg); // boolean
```

**Event lifecycle**: `configured` → `success | error | aborted | timeout` → `complete` → `all-complete`

Additional events: `retry` (emitted on each retry attempt)

Events use native `EventTarget` internally while retaining `(event, data)` callbacks, context binding, and removable registration handles. Success data is `unknown`: decoded bodies, raw responses, and stream acquisition do not share one result shape. For response headers, use `afterResponse` or `request()`, not a cast of every success payload to `Response`. Completion follows the ownership rules below; it does not imply a returned stylesheet was removed or a chained iterable was consumed.

### Error Handling

Non-2xx responses throw an error with `name === 'HttpError'`. Aborted and timed-out requests also produce an `HttpError` with synthetic status codes.

```typescript
import { isHttpError } from '@d1g1tal/transportr';

try {
	const user = await api.getJson('/users/1');
} catch (error) {
	if (isHttpError(error)) {
		console.error(error.statusCode);  // HTTP status code
		console.error(error.statusText);  // HTTP status text
		console.error(error.entity);      // parsed response body (if any)
		console.error(error.url?.href);   // request URL
		console.error(error.method);      // HTTP method used
		console.error(error.timing);      // monotonic { start, end, duration } in ms
	}
}
```

**Synthetic status codes for non-HTTP failures:**

| Code | Text | Cause |
|------|------|-------|
| `499` | `Aborted` | Cancelled via `controller.abort()` or `Transportr.abortAll()` |
| `504` | `Request Timeout` | `timeout` option exceeded |

`abortAll()` now rejects pending requests with status `499` and a `DOMException` (`AbortError`) cause, rather than the old status `500`/string cause. It also cancels deferred calls made earlier in the same tick.

### Abort & Timeout

```typescript
// Per-request timeout
await api.get('/slow', { timeout: 5000 });

// Manual abort via AbortController
const controller = new AbortController();
api.get('/data', { signal: controller.signal });
controller.abort();

// Abort all in-flight requests
Transportr.abortAll();
```

### XSRF/CSRF Protection

XSRF protection reads a token cookie and attaches it as a request header. By default, tokens are only attached to **same-origin requests** to prevent exfiltration, and are omitted when `credentials: 'omit'` is set.

```typescript
// Default: reads 'XSRF-TOKEN' cookie, sets 'X-XSRF-TOKEN' header (same-origin only)
await api.post('/data', payload, { xsrf: true });

// Custom cookie/header names
await api.post('/data', payload, {
	xsrf: { cookieName: 'MY-CSRF', headerName: 'X-MY-CSRF' }
});

// Explicitly permit sending to trusted cross-origin endpoint
await api.post('https://partner.api.com/data', payload, {
	xsrf: { allowCrossOrigin: true }
});
```

### Custom Fetch Injection

Inject a custom `fetch` implementation (e.g., in Next.js/Remix/SvelteKit server-side renderers, test mocking harnesses, or Cloudflare Workers):

```typescript
const api = new Transportr('https://api.example.com');

// Use custom fetch per-request
const data = await api.getJson('/data', {
	fetch: customFetchImplementation
});
```

### Streaming

Import explicit parser factories from `/stream` to parse any body verb:

```typescript
import { sse, ndjson } from '@d1g1tal/transportr/stream';

// SSE supports LF, CRLF, and CR line endings
for await (const event of await api.post('/chat/completions', { prompt }).as(sse())) {
	console.log(event.event, event.data);
}

interface LogEntry { ts: number; message: string; }
for await (const entry of await api.get('/logs/stream').as(ndjson<LogEntry>())) {
	processEntry(entry);
}
```

Both default to **1 MiB per event/record**; factory options use `maxRecordBytes`, e.g. `ndjson({ maxRecordBytes: 2 * 1024 * 1024 })`. NDJSON generics assert record shapes without validating them. Size-limit and JSON parse failures can occur during iteration, after acquisition succeeds.

Root `getEventStream()` and `getJsonStream<T>()` load the parser module lazily and return **`DisposableAsyncIterable`**. They use the request/instance `maxStreamRecordBytes` option. `getEventStream()` uses POST when `options.body` is truthy, otherwise GET; `getJsonStream()` uses GET.

```typescript
const entries = await api.getJsonStream<LogEntry>('/logs/stream', {
	maxStreamRecordBytes: 1024 * 1024
});
try {
	for await (const entry of entries) {
		processEntry(entry);
	}
} finally {
	entries.dispose(); // Also safe before iteration starts
}
```

#### Ownership and disposal

| Result | Lifetime and caller responsibility |
|---|---|
| `request<T>()` → `DisposableResponse<T>` | Operation stays owned until body completion, error, cancellation, or `response.dispose()`. Read/cancel the body or dispose it, even if you only needed headers. |
| `getEventStream()` / `getJsonStream()` | Operation stays owned/abortable until iteration completes, fails, returns early, or is disposed/aborted. `dispose()` also releases a never-started stream. |
| `.stream()` / `getStream()` / automatic octet-stream | Operation completes at acquisition. The caller owns the `ReadableStream`; consume it or cancel it (use the reader's `cancel()` if locked). |
| `.as(sse())` / `.as(ndjson())` | Operation completes at acquisition. Returns a plain `AsyncIterable`, **without `dispose()`**; consume it or exit an active iteration to release its reader. Prefer named helpers if you may abandon it before iteration. Do not rely on `abortAll()` after acquisition. |
| `getStylesheet()` / `.as(stylesheet())` | Request completes after load; the stylesheet and Blob URL remain until its idempotent `dispose()` removes/revokes them. `abortAll()` after settlement does not remove it. |

Script and image object URLs are revoked on load/error/abort. Script elements are transient; returned images belong to the caller. `safe()` covers only acquisition/initial settlement, **not later iteration, body reads, or disposal errors**.

## Security & CSP Guidance

### Content Dispatch vs. Explicit Execution
- Built-in automatic decoding and raw `request()` **never execute JavaScript or inject CSS** into the DOM just because of a response content type.
- `/dom` methods `getScript()` and `getStylesheet()`, or explicit `.as(script())` / `.as(stylesheet())` parsers, intentionally execute/apply the fetched content. Use these only with trusted sources.

### Content Security Policy (CSP)
When using `/dom` loaders in a browser with a strict Content Security Policy (CSP), configure the policy for the actual resource and execution model. The loader supports a CSP `nonce`, integrity metadata, cross-origin mode, and referrer policy through the `elementAttributes` request option (e.g. `web.getScript(url, { elementAttributes: { nonce, integrity } })`), and rejects through the request lifecycle if aborted while loading. A nonce is not a substitute for a trusted source policy, and allowing `blob:` alone does not establish an origin allowlist. `getScript()` removes its transient element and revokes its object URL after load or error. A successful stylesheet remains applied until its `dispose()` method is called.

### Sanitization Policy
Built-in HTML/XML automatic decoding is strictly sanitized. `/dom` conveniences and parser factories also use **DOMPurify** by default, with explicit policy overrides. `sanitizePreset: 'bypass'` on DOM conveniences or a factory policy of `'bypass'` skips sanitization; preserved scripts or raw CSS remain the caller's responsibility when inserted into a live document.

## Submodule Imports

Modular entry points and constants are available as submodule imports:

| Export Subpath | Description |
|---|---|
| `@d1g1tal/transportr` | Core client, `safe`, `isHttpError`, public types, lazy automatic DOM handling and stream shortcuts |
| `@d1g1tal/transportr/dom` | `DomTransportr` and `html`, `fragment`, `xml`, `script`, `stylesheet`, `image` parser factories |
| `@d1g1tal/transportr/stream` | `sse`, `ndjson`, and the `StreamParserOptions` type |
| `@d1g1tal/transportr/http-error` | `HttpError` |
| `@d1g1tal/transportr/response-status` | `ResponseStatus` |
| `@d1g1tal/transportr/constants` | Legacy constants, including a real `MediaType`-valued `defaultMediaType` |
| `@d1g1tal/transportr/request-header` | Request header name constants |
| `@d1g1tal/transportr/response-header` | Response header name constants |
| `@d1g1tal/transportr/request-method` | Request method constants |
| `@d1g1tal/transportr/content-type` | Content-type string constants |

### Progress Tracking

Progress callbacks receive `{ loaded, total, percentage }`. Unknown totals use `null` for both `total` and `percentage`; compressed or otherwise incomparable encoded/decoded lengths also report unknown totals rather than a misleading percentage.

```typescript
// Download progress
await api.getBlob('/large-file', {
	onDownloadProgress: ({ loaded, total, percentage }) => {
		console.log(`${percentage}% (${loaded}/${total})`);
	}
});

// Upload progress
await api.post('/upload', largeBlob, {
	onUploadProgress: ({ loaded, total, percentage }) => {
		console.log(`Uploading: ${percentage}%`);
	}
});
```

### Safe Results

`safe<T>(promise: PromiseLike<T>)` returns `Promise<Result<T, Error>>`: `[true, data]` on success or `[false, error]` on failure. It accepts chained requests, selected-parser promises, and other promise-like values. Error identities are preserved (`HttpError` remains an `HttpError`); non-Error rejections become `Error(String(reason))`.

```typescript
import { safe, isHttpError } from '@d1g1tal/transportr';

const [ok, result] = await safe(api.get('/users/1').json<User>());
if (ok) {
	console.log(result?.name); // User | undefined
} else if (isHttpError(result)) {
	console.error(result.statusCode); // typed as HttpError
} else {
	console.error(result.message); // Error
}
```

Only the passed promise's **initial settlement** is captured, not later stream iteration, raw-body reads, or disposal. Synchronous errors while constructing the argument (such as a late parser selection) happen before `safe()` is called and are not caught either.

### Concurrent Requests

```typescript
// Run multiple requests in parallel
const [users, posts] = await Transportr.all([
	api.getJson('/users'),
	api.getJson('/posts')
]);

// Race requests — first to settle wins, losers are aborted
const fastest = await Transportr.race([
	(signal) => api.getJson('/primary-cdn/data', { signal }),
	(signal) => api.getJson('/fallback-cdn/data', { signal })
]);
```

### HTML Selector Support

```typescript
// Get a specific element from HTML response
const nav = await web.getHtml('/page', {}, 'nav.main');
const item = await web.getHtmlFragment('/partial', {}, '.item:first-child');
```

### FormData & Raw Bodies

FormData, Blob, ArrayBuffer, ReadableStream, TypedArray, and URLSearchParams are sent as-is. FormData without an explicit `Content-Type` lets the runtime infer its multipart boundary. Explicit compatible raw-body `Content-Type` headers are preserved; streams are sent with the runtime's half-duplex request setting when supported.

```typescript
const form = new FormData();
form.append('file', fileBlob, 'photo.jpg');
await api.post('/upload', form);
```

### Custom Content-Type Handlers

```typescript
// Register a custom handler (takes priority over built-in)
Transportr.registerContentTypeHandler('csv', async (response) => {
	const text = await response.text();
	return text.split('\n').map(row => row.split(','));
});

// Remove a handler
Transportr.unregisterContentTypeHandler('csv');
```

### Cleanup

```typescript
// Tear down a single instance
api.abortAll();
api.destroy();

// Tear down all global state
Transportr.unregisterAll();

// Clear only global hooks without aborting in-flight requests
Transportr.clearHooks();
```

### Method Chaining

Instance methods `configure()`, `addHooks()`, and `clearHooks()` return `this`; `unregister()` returns a boolean:

```typescript
api
	.configure({ timeout: 5000, credentials: 'include' })
	.configure({ headers: { 'Authorization': `Bearer ${token}` } })
	.addHooks({ beforeRequest: [myHook] })
	.clearHooks()
	.addHooks({ afterResponse: [logHook] });
```

### Instance Properties

| Property | Type | Description |
|----------|------|-------------|
| `baseUrl` | `URL` | The base URL used for all requests from this instance |

### Static Properties

| Property | Description |
|----------|-------------|
| `Transportr.CredentialsPolicy` | Credentials policy constants |
| `Transportr.RequestMode` | Request mode constants |
| `Transportr.RequestPriority` | Request priority constants |
| `Transportr.RedirectPolicy` | Redirect policy constants |
| `Transportr.ReferrerPolicy` | Referrer policy constants |
| `Transportr.RequestEvent` | Event name constants |
| `Transportr.all(requests)` | Run requests in parallel (`Promise.all` with tuple typing) |
| `Transportr.race(requests)` | Race request factories; auto-aborts losers |
| `Transportr.abortAll()` | Abort all in-flight requests across all instances |
| `Transportr.addHooks(hooks)` | Add global lifecycle hooks |
| `Transportr.clearHooks()` | Remove all global hooks |
| `Transportr.register(event, handler)` | Register a global event handler |
| `Transportr.unregister(registration)` | Remove a global event handler |

### Submodule Imports

HTTP string constants are available as named submodule imports, useful for avoiding magic strings and getting autocomplete. These are separate from the legacy `/constants` module's `MediaType` objects.

#### `@d1g1tal/transportr/request-header`

Request header name constants.

```typescript
import { Transportr } from '@d1g1tal/transportr';
import { RequestHeader } from '@d1g1tal/transportr/request-header';

const api = new Transportr('https://api.example.com', {
	headers: {
		[RequestHeader.AUTHORIZATION]: 'Bearer token',
		[RequestHeader.CONTENT_TYPE]: 'application/json',
		[RequestHeader.ACCEPT_LANGUAGE]: 'en-US'
	}
});
```

#### `@d1g1tal/transportr/request-method`

HTTP method string constants.

```typescript
import { Transportr } from '@d1g1tal/transportr';
import { RequestMethod } from '@d1g1tal/transportr/request-method';

const api = new Transportr('https://api.example.com');
const response = await api.request('/data', { method: RequestMethod.PATCH });
response.dispose();
```

#### `@d1g1tal/transportr/content-type`

MIME type string constants covering common content types (JSON, HTML, XML, CSS, images, audio, video, and more).

```typescript
import { Transportr } from '@d1g1tal/transportr';
import { RequestHeader } from '@d1g1tal/transportr/request-header';
import { ContentType } from '@d1g1tal/transportr/content-type';

const api = new Transportr('https://api.example.com', {
	headers: { [RequestHeader.ACCEPT]: ContentType.JSON }
});

// Use as a content-type value
const csvData = 'id,name\n1,Alice';
await api.post('/upload', csvData, {
	headers: { [RequestHeader.CONTENT_TYPE]: ContentType.CSV }
});
```

#### `@d1g1tal/transportr/response-header`

Response header name constants — useful when reading headers from a response.

```typescript
import { Transportr } from '@d1g1tal/transportr';
import { ResponseHeader } from '@d1g1tal/transportr/response-header';

const api = new Transportr('https://api.example.com');
const response = await api.request('/data');
try {
	const etag = response.headers.get(ResponseHeader.ETAG);
	const retryAfter = response.headers.get(ResponseHeader.RETRY_AFTER);
	const location = response.headers.get(ResponseHeader.LOCATION);
} finally {
	response.dispose();
}
```

## License

[MIT](LICENSE)
