# Transportr — Copilot Instructions
`@d1g1tal/transportr` v6: Fetch wrapper with explicit response parsers, automatic content-type decoding, abort/timeout, native lifecycle events, retry, dedupe, hooks, and XSRF.

Stack: strict TypeScript (`isolatedDeclarations`, `verbatimModuleSyntax`) | ESM `.js` output | pnpm (packageManager pin) | tsbuild | Vitest + Playwright. Public types: src/index.ts and src/core.ts.

Runtime: Node ≥24.0.0 or modern browsers. Use a current Node 24 patch or Node 26 for development; jsdom and build tooling have stricter patch requirements. Optional jsdom ≥30 supports Node HTML/XML parsing only, without installing DOM globals.

## Commands
- `pnpm build` / `pnpm build:watch`; `pnpm build:release` forces a minified build.
- `pnpm type-check`; `pnpm exec tsc --noEmit -p tests/tsconfig.json` checks tests and published-entry fixtures (build first).
- `pnpm lint` checks ./src; `eslint-plugin-es-x` restricts ECMAScript and Intl features to the ES2024 lib in tsconfig.json. Use tabs, single quotes, Unix newlines, export JSDoc, strict typed linting, and prefix unused variables with `_`.
- `pnpm test` runs unit + integration; focused runs: `pnpm exec vitest run --project unit --project integration <test files>`.
- `pnpm test:browser` runs Chromium; its pre-script installs Chromium. On Linux CI, install system dependencies with `pnpm exec playwright install --with-deps chromium`.
- `pnpm test:coverage` runs all three projects; `pnpm test:coverage:unit` runs unit coverage. Reports: tests/coverage/.
- `pnpm size` builds fresh minified dist and enforces the initial static ESM graph limit; run before browser packaging tests. Do not run builds/size concurrently against dist.
- `pnpm benchmark` uses tests/benchmarks/request-pipeline.ts and freshly built output.

CI: unit/lint/types/build on Node 24 and 26; integration on 26; browser job on 26 runs `pnpm size` before Chromium tests and combined coverage.

## Public API and Scheduling
- One signature per core request method: `get(path?, options?)`; `post`/`put`/`patch`/`delete(path?, body?, options?)`. Use `undefined` placeholders; non-string paths reject rather than shifting arguments.
- These methods return `ResponsePromise` (src/response-promise.ts), a `PromiseLike<unknown>`, not a native Promise. The root exports its type, not its constructor.
- Execution and `configured` are deferred to the next microtask even when unobserved. Select one parser synchronously before execution/observation; second/late selection throws `TypeError`. `.then`/`.catch`/`.finally` lock the selection (automatic if none). Observations share one logical request/decoder/result, with normal retries preserved.
- `.json<T>()`, `.text()`, `.blob()`, `.arrayBuffer()`, `.stream()`, `.as(parser)` return native promises. Parser `accept` metadata overrides default/request headers before hooks; hooks may still override it.
- JSON generics assert shapes, not runtime validation. Explicit JSON ignores response Content-Type and returns `T | undefined` for empty/204/205 bodies; malformed JSON fails. Use a validating `.as()` parser for checked data.
- `getJson<T>`, `getText`, `getBlob`, `getBuffer`, `getStream` are thin parser delegates. Plain automatic bodies are `unknown`; do not reintroduce automatic request generics or result-mode options.
- `head(path?, options?)` retains automatic `Promise<unknown>` behavior; `options(path?, options?)` returns `Promise<string[] | undefined>`; `request<T>(path?, options?)` returns a disposable raw response. These and named parsed-stream helpers start configuration synchronously.
- `safe(PromiseLike)` (src/safe.ts) returns Result tuples, preserves Error identity, and normalizes non-Error rejections. It catches initial settlement, not argument-construction errors, later iteration, body reads, or disposal.

## Architecture
- src/transportr.ts: shared class/global state; `#respond` schedules decoded requests; `#executeRequest` owns setup → beforeRequest hooks → fetch/retry → afterResponse hooks; mode-specific callers retain decoding and completion timing.
- src/request-operation.ts: one resource owner for signals, responses/readers, cancellation, and terminal cleanup. Preserve raw/parsed-stream deferred ownership.
- src/response-handlers.ts: native parsers and lazy DOM wrappers. src/content-type-resolver.ts lazily loads MediaType matching and bounded caches; custom registrations take priority and invalidate cached resolutions.
- src/dom.ts: `DomTransportr extends Transportr`, plus `html`, `fragment`, `xml`, `script`, `stylesheet`, `image` factories. ESM entries share root globals without mutating the registry on import.
- src/dom/handlers.ts: DOM environment, sanitization, selectors' parsed roots, and browser resource loaders. No runtime import of the subclass/core class.
- src/stream.ts: `sse`/`ndjson` parsers. Root `getEventStream`/`getJsonStream` lazy-load them.
- src/internal-constants.ts stays lightweight. Public src/constants.ts retains real MediaType objects. Dependencies: @d1g1tal/media-type, evicting-cache, DOMPurify; jsdom is an optional peer.

## DOM and Stream Contracts
- Preserve automatic JSON/`+json`, text fallbacks, sanitized HTML/XML/`+xml` Documents, PNG image loading, and octet-stream bodies. Missing/malformed/unsupported types and automatic 204/205 return `undefined` and cancel unread bodies.
- HTML/XML/PNG lazy-load the DOM implementation; import failure or abort while waiting must reject/clean up, never return unsanitized markup or a string fallback.
- DOM conveniences are only on `/dom`. `getHtml`/`getHtmlFragment` each retain two selector overloads: omitted/empty selector returns the root; nonempty returns `Element | null`; dynamic string includes both.
- Automatic HTML/XML remain strict. Explicit factories take their own policies; DOM conveniences resolve request policy → instance policy → strict. Keep `sanitizePreset` and granular `sanitization` support.
- Script/CSS execution is explicit only. Script/style/image loaders reject outside a browser; optional jsdom does not load subresources. Script/image Blob URLs are revoked on settlement; applied stylesheets retain their URL until idempotent `dispose()`.
- Named parsed streams stay owned/abortable until iteration completion, error, early return, abort, or `dispose()` (including before iteration). Default cap: 1 MiB via `maxStreamRecordBytes`.
- `.as(sse())` / `.as(ndjson())` return plain AsyncIterable without dispose, complete at acquisition, and use factory `maxRecordBytes`. Iterate or exit active iteration to release readers; prefer named helpers for disposal before iteration.
- `.stream()` / `getStream()` return caller-owned `ReadableStream | null` at acquisition. Read/cancel them; do not promise later `abortAll()` ownership. Raw `request()` stays owned until body completion/cancellation/disposal.

## Events, Hooks, Abort, and Errors
- src/event-bus.ts uses native EventTarget with `(event, data)`, context binding, and registration handles. Global/instance `register` and `unregister` are retained; both unregister methods return boolean. Success payloads are `unknown`.
- Lifecycle: `configured` → `success|error|aborted|timeout` → `complete` → `all-complete`, with `retry` per retry attempt. Preserve mode-specific timing, not a single completion schedule for all resources.
- Hook arrays: `beforeRequest`, `afterResponse`, `beforeError`; global → instance → per-request. `global: false` suppresses global events, not global hooks.
- src/signal-controller.ts composes native `AbortSignal.any`/`AbortSignal.timeout`. Instance `abortAll()` affects owned operations; static `abortAll()` affects all. Generation counters also cancel same-tick deferred requests.
- HttpError carries status, entity, cause, URL/method/timing; abortAll produces 499 with a DOMException AbortError cause, timeout produces 504. Narrow errors with `isHttpError`.
- `configure`, `addHooks`, `clearHooks` return `this`. `destroy()` removes instance hooks/events; call `abortAll()` separately to cancel requests.

## Request Policies
- POST/PUT/PATCH/DELETE accept positional bodies. Preserve raw bodies, FormData boundary inference, and Node half-duplex stream uploads; never replay caller-owned ReadableStream bodies during retry.
- Headers/searchParams merge instance → request → method/parser defaults; fresh normalized containers per request. Preserve repeated query parameters within a source.
- RetryOptions: `limit`, `statusCodes`, `methods`, `delay`, `backoffFactor`. Defaults: 0 retries, codes `[408,413,429,500,502,503,504]`, methods `['GET','PUT','HEAD','DELETE','OPTIONS']`, 300ms, ×2. Keep Retry-After and timer-bound validation.
- Dedupe requires eligible GET/HEAD and `credentials: 'omit'`; URL, method, credentials and effective identity headers scope sharing. Each consumer gets a clone and independent cancellation.
- XSRF is opt-in, same-origin by default, and off with omitted credentials. Defaults: `XSRF-TOKEN` cookie → `X-XSRF-TOKEN` header; cross-origin needs explicit opt-in.
- Error bodies default to a bounded 64 KiB UTF-8 prefix; stream records default to 1 MiB. Byte limits are finite non-negative safe integers; zero is a zero-byte cap.

## Packaging
- ESM deployments must serve complete dist, including relative shared/lazy chunks. Explicit JSON uses the initial static graph; automatic JSON additionally loads MIME resolver/cache/media-type chunks, not DOM/sanitizer/stream code.
- `pnpm size` measures as-shipped minified assets with separately summed gzip-9 sizes, not consumer tree-shaking. Enforced initial static graph limit: 12,000 bytes (the original 8,000 target was not achieved); optional/root-total/subpath/IIFE sizes are separate reports.
- Every IIFE is self-contained and synchronously exposes classic-script globals. Root also inlines DOM. No lightweight/companion loader or IIFE size gate. Prefer one build per page; root and DOM IIFEs have separate core state.

## Testing
- Vitest unit/integration default to Node; DOM-only suites opt into jsdom by file directive. Browser project uses real Chromium for DOM loaders, EventTarget realm behavior, and IIFE packaging.
- Use `startTestServer()` in tests/scripts/server.ts (ephemeral local node:http server) for network behavior, not third-party endpoints. Retain focused mocks where they characterize parser/registry behavior.
- Preserve request/parser-once, synchronous-selection, registry-invalidation, cross-entry globals, abort/ownership, and lazy-load-failure regressions.
- tests/fixtures/result-consumer imports published entries, not source aliases. Keep positive/negative contract coverage, the ResponsePromise type export, and a cast-free `DomTransportr` → root `Transportr` assignment to catch duplicate nominal declarations.

## Tasks
- Add parsers at the appropriate native/DOM/stream boundary. `ResponseHandler<T>` returns `Promise<T>`, accepts optional ResourceLoaderOptions, and may carry readonly `accept` metadata; results are unconstrained.
- Use `Transportr.registerContentTypeHandler(type, handler)` / `unregisterContentTypeHandler(type)` for registry changes. Keep conveniences thin via `.as()` or protected `getWith`, not duplicate pipelines.
- Hooks take arrays: `api.addHooks({ afterResponse: [response => response] })`; per-request: `api.get(path, { hooks: { beforeError: [error => error] } })`.
- Follow docs/release-process.md. The user owns commits; use Conventional Commits with bulleted bodies and a concrete `BREAKING CHANGE:` footer for breaking releases (`!` alone is insufficient). No Co-authored-by trailers. Do not manually edit version/CHANGELOG or invoke release/publish lifecycles for validation.
