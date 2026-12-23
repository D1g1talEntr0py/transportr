# [6.0.0](https://github.com/D1g1talEntr0py/transportr/compare/v5.2.2...v6.0.0) (2026-12-23)

* feat(api)!: add explicit response parsers and split optional entries ([ab3caf6](https://github.com/D1g1talEntr0py/transportr/commit/ab3caf6ac651c61de2fcc0e79f1f7ee6515ceafd))

### Bug Fixes

* **deps:** resolve five npm security advisories ([9b10e11](https://github.com/D1g1talEntr0py/transportr/commit/9b10e11116a79a3eca854330f5b1e2b8bf9ecebe))
* **signal-controller:** notify listeners added after the signal aborts ([70bf636](https://github.com/D1g1talEntr0py/transportr/commit/70bf636bccfabd81ff91b3ef53e80aea5d25299b))
* **test:** update path in ResponsePromise test to use '/echo' and verify request details ([2fc93fa](https://github.com/D1g1talEntr0py/transportr/commit/2fc93fa126135304afd7905947c329e6308a9bce))
* **utils:** return the raw cookie value when URI decoding fails ([8a3c2b2](https://github.com/D1g1talEntr0py/transportr/commit/8a3c2b23c3f76c7062d8758e8fe9a832f5ed79dc))

### Features

* **exports:** add http-error, response-status and constants subpaths ([f9b3415](https://github.com/D1g1talEntr0py/transportr/commit/f9b34154579a3b89cc855199dc76812319f57a0f))
* **requests:** add disposable responses and harden request lifecycle ([3aa66a4](https://github.com/D1g1talEntr0py/transportr/commit/3aa66a4a724c015242eda75ecee4792c730da4a4))

### BREAKING CHANGES

* Require Node.js 24 or later. Pass paths, bodies, and
  options in fixed positions, using undefined for omitted arguments.
  GET, POST, PUT, PATCH, and DELETE return a deferred ResponsePromise
  with unknown automatic results. Select .json<T>() or another parser
  before observing it, and replace unwrap with safe(). Import DOM
  conveniences from @d1g1tal/transportr/dom and use explicit loaders for
  scripts and stylesheets. Replace /iife/* imports with ESM exports or
  load dist/iife files as classic scripts. Streams default to a 1 MiB
  record limit, and abortAll() now rejects with status 499.

## [5.2.2](https://github.com/D1g1talEntr0py/transportr/compare/v5.2.1...v5.2.2) (2026-08-30)


### Bug Fixes

* **release:** forgot to remove the -s flag that pnpm no longer supports for some reason ([9c9641f](https://github.com/D1g1talEntr0py/transportr/commit/9c9641fd753b193a1d85cdceca1ab8c7f842aff0))
* **requests:** expose request option edge cases ([4b65b15](https://github.com/D1g1talEntr0py/transportr/commit/4b65b152b3ea26217106889a76155310d810d47e))
* **response-handlers:** harden response parsing edge cases ([2d2d012](https://github.com/D1g1talEntr0py/transportr/commit/2d2d0124c280545bb5bca8d8263868c7264abcfe))

## [5.2.1](https://github.com/D1g1talEntr0py/transportr/compare/v5.2.0...v5.2.1) (2026-08-04)
* multiple rel tokens, scripts and styles in fragments are now preserved (6af2c548008ae3abaabb98e096d6a33302e94d7d)

## [5.2.0](https://github.com/D1g1talEntr0py/transportr/compare/v5.1.0...v5.2.0) (2026-08-04)
* enhance sanitization to preserve <head> content and inline script markup (94df309fb92f9be8ab0c559f43892f4d92cc44ce)

## [5.1.0](https://github.com/D1g1talEntr0py/transportr/compare/v5.0.4...v5.1.0) (2026-08-04)
* add granular control for sanitization with allowStyles option to preserve styles and stylesheets (e8cf1fee62ef88bcd1cac19349dd79c0a729dbe6)

## [5.0.4](https://github.com/D1g1talEntr0py/transportr/compare/v5.0.3...v5.0.4) (2026-08-04)
* preserve template script tags in HTML documents and fragments when allowScripts is enabled (6ee4ec39955f981b03ee410d18fcc9acf6a240ce)

## [5.0.3](https://github.com/D1g1talEntr0py/transportr/compare/v5.0.2...v5.0.3) (2026-08-04)
* enhance sanitization policy documentation and improve script handling in tests (67d5a6a0a2bf8dd6abdab1931f9a08a68e9c9eda)

## [5.0.2](https://github.com/D1g1talEntr0py/transportr/compare/v5.0.1...v5.0.2) (2026-08-04)
* response handling and sanitization policies were not getting cleared (9f184f131e138cc9f3cc1217e4cd837d1803ec67)
- Simplified document parsing by using `parseDocumentWithPreset` and `parseFragmentWithPreset` in `parseSanitizedDocument` and `handleHtmlFragment`.
- Removed unnecessary calls to `env.domReady()` in response handlers.
- Enhanced sanitization policy resolution to include `allowScripts` option.
- Added tests to ensure template script tags are stripped by default and preserved when `preserveTemplateScripts` is enabled.
- Verified that script tags are preserved when `allowScripts` is set, while still sanitizing other unsafe markup.

* **deps:** updated github actions (10159baf4d0047e7be8b9fdea812bf1a375613fe)

## [5.0.1](https://github.com/D1g1talEntr0py/transportr/compare/v5.0.0...v5.0.1) (2026-07-28)
* **deps:** upgrade dependencies to address critical security vulnerabilities (615569cda3d5198fc899d930621a992302e3b886)
Addresses the following security issues:
- DOMPurify: CUSTOM_ELEMENT_HANDLING bypasses afterSanitizeElements for allowed custom elements
- @vitest/browser: Browser Mode provider commands bypass the file-access permission gate
- brace-expansion: DoS via exponential-time expansion of consecutive non-expanding {} groups
- PostCSS: Path Traversal in Previous Source Map Auto-Loading (sourceMappingURL) leads to Arbitrary .map File Disclosure

Upgrades:
- pnpm: 11.9.0 → 11.17.0
- dompurify: 3.4.11 → 3.4.12
- @eslint/eslintrc: 3.3.5 → 3.3.6
- @types/node: 26.1.0 → 26.1.1
- @typescript-eslint/eslint-plugin: 8.62.1 → 8.65.0
- @typescript-eslint/parser: 8.62.1 → 8.65.0
- @vitest/browser: 4.1.9 → 4.1.10
- @vitest/browser-playwright: 4.1.9 → 4.1.10
- @vitest/coverage-v8: 4.1.9 → 4.1.10
- @vitest/ui: 4.1.9 → 4.1.10
- eslint: 10.6.0 → 10.8.0
- eslint-plugin-jsdoc: 63.0.10 → 63.3.1
- globals: 17.7.0 → 17.8.0
- jsdom: 29.1.1 → 30.0.0
- playwright: 1.61.1 → 1.62.0
- typescript: 6.0.3 → @typescript/typescript6@6.0.2
- typescript-eslint: 8.62.1 → 8.65.0
- vitest: 4.1.9 → 4.1.10
- Add @typescript/native: npm:typescript@7.0.2

* **config:** remove deprecated stableTypeOrdering from tsconfig (2a350807b15023374de580847014a485ac76ec57)
* **docs:** update badges in README to use shields.io (2b4f368abfe9cff994343368f0af30ed69de2680)
* fix coverage test (75cf11dc4f7e4a56aaca36f5ca0c64ff69b7b913)

## [5.0.0](https://github.com/D1g1talEntr0py/transportr/compare/v4.0.3...v5.0.0) (2026-07-03)
* **sanitize:** redesign HTML and XML response sanitization with presets (b96a3e9adec0e24e6249e4840f24673e171f1cf0)
* **deps:** upgrade dependencies and configure vitest browser testing (373d7f4cce31165737bac5d2c742f4a76b835792)

## [4.0.3](https://github.com/D1g1talEntr0py/transportr/compare/v4.0.2...v4.0.3) (2026-06-07)

### Bug Fixes

* use FORCE_BODY and RETURN_DOM_FRAGMENT to correctly preserve top-level script elements in sanitized fragments (8bdf29b43eaf1a961e9096d25528633a617e17f2)
The div-wrapper approach in the previous fix worked in jsdom (vitest's test
environment) but silently dropped script-only or leading-script fragments in
real browser environments. DOMPurify's FORCE_BODY option is the documented
solution for anchoring script/style elements to the body context so they
survive sanitization. RETURN_DOM_FRAGMENT returns the DocumentFragment
directly, eliminating the need for a second createContextualFragment parse.

## [4.0.2](https://github.com/D1g1talEntr0py/transportr/compare/v4.0.1...v4.0.2) (2026-06-07)

### Bug Fixes

* the REAL fix for the previous regression with allowing scripts (2318e91894c4b1096101e5061518fd867fd5f6e8)

## [4.0.1](https://github.com/D1g1talEntr0py/transportr/compare/v4.0.0...v4.0.1) (2026-06-07)

### Bug Fixes

* fixed regression in allowing scripts in a per-request basis (6a4519933d8304b158a891fe4bbf497904ca2110)

## [4.0.0](https://github.com/D1g1talEntr0py/transportr/compare/v3.3.5...v4.0.0) (2026-05-25)

### ⚠ BREAKING CHANGES

* Internal class properties prefixed with underscore have been migrated to native ES private properties using `#`. These fields are no longer accessible from tests or external users.

### Bug Fixes

* **ci:** fix linting error (b8ade0341f9b9b5af378ff7eeb19dc9225f31a0c)
* **security:** sanitize html fragments when scripts are permitted (4986005a941fff7ccb244f2119aeed4546bacec9)

### Code Refactoring

* migrate to native ES private properties and rewrite test suite (de5e8ce63844f723864e79b826be04c625ee6456)

### Build System

* **deps:** upgrade dependencies and bump minimum Node.js version (dd3697f7829378868df26e6289a4f9d5c6ab066d)
* Updates Node.js engine requirement to v22+ (9e03a885992762a0e9dc8ecfcdb9dea6bcb6c0df)
Bumps the minimum required Node.js version to 22.0.0 in package engines and updates the project documentation to reflect this new requirement. This ensures compatibility with modern Node.js features and lifecycle.


### Continuous Integration

* configure PNPM release age and update Node matrix (0bdea4bbe5bafcad6664cb12028ead1bda8c2a4c)
* Updates GitHub Actions and test matrix (c7970c8dc777e7b7a63261c95208a7f9ec0cb316)
Upgrades several GitHub Actions dependencies to their respective v6 versions across all workflows. Also adjusts the CI matrix to test against Node.js 22 and 24, removing Node.js 20 in alignment with the updated engine requirements.

## [3.3.5](https://github.com/D1g1talEntr0py/transportr/compare/v3.3.4...v3.3.5) (2026-05-09)

### Performance Improvements

* optimize response handlers and core hot paths (7c6253b24eec6e62e7cf5ba3802f72b9cb6437a1)
Optimizes reading chunked text/EventSource streams by avoiding excessive string slices and arrays.
Updates the request core by factoring out internal retry logic and applying several performance-focused hot path optimizations.
Optimizes object property merging and array merges when building request options.


### Build System

* update dependencies (7e30da61b41c5edf7d51d410518865cdb797882f)
Updates various dependencies and unifies node engine to >=20.0.0 across all packages.

* update pnpm-workspace allowBuilds (cfabc24e652af782549fe7cf671ef46bef464388)
Simplifies the pnpm-workspace config by only keeping esbuild in the `allowBuilds` list.

## [3.3.4](https://github.com/D1g1talEntr0py/transportr/compare/v3.3.3...v3.3.4) (2026-04-14)

### Bug Fixes

* **build:** update tsbuild to fix missing source map reference in iife output (b06dbefd2db54e1739d36a7db3e4babf59feaf41)

## [3.3.3](https://github.com/D1g1talEntr0py/transportr/compare/v3.3.2...v3.3.3) (2026-04-14)

### Bug Fixes

* **build:** restore IIFE format output (2698d3de6591c06bac77654e05dbad27d10ac2c9)
Replaces the accidentally disabled IIFE build configuration so the library can once again be consumed via standard script tags in a browser environment.


### Miscellaneous Chores

* **deps-dev:** bump dev dependencies (f835b889d7f9af06823d4e8d6f96d9425916527a)
Updates several development dependencies to their latest versions, including `@typescript-eslint` packages, `@d1g1tal/tsbuild`, and `globals`. The lockfile is updated accordingly to reflect the new dependency tree and resolved versions.

## [3.3.2](https://github.com/D1g1talEntr0py/transportr/compare/v3.3.1...v3.3.2) (2026-04-11)

### Performance Improvements

* improve stream processing and options handling (da83c8fd54c83cb73e30cc82b12fa1fc74a92d77)
Enhances the handling of EventStream and NDJSON responses by introducing a robust `readDelimited` generator, correctly parsing Server-Sent Events according to spec. Refactors stream response handlers to use standard DOMParser where appropriate and properly manage object URLs safely with `withObjectURL`.

Optimizes request options processing to utilize native Headers and URLSearchParams constructors, avoiding deep merges where unnecessary.


### Miscellaneous Chores

* format and config updates (78c2e2826a1aad447869b1ca25d2afc79dadbf08)
Updates `.gitignore` to ignore the `benchmarks/` directory. Adjusts ESLint config to no longer require JSDoc for arrow functions. Disables IIFE generation in `tsconfig.json`.


### Tests

* add stream tests (58f0d8214aa8c35fb211e541d3946dcb6f23349b)
Adds thorough testing for the updated stream handling, including passing options as the first argument, stream error handling, and applying hooks.


### Build System

* update dependencies (162a4cc3a35ce06df2cdb5ba858a942b7639fcaa)
Updates various dependencies and their types, including `@d1g1tal/subscribr`, `@d1g1tal/tsbuild`, `@types/node`, and others in the lockfile.

## [3.3.1](https://github.com/D1g1talEntr0py/transportr/compare/v3.3.0...v3.3.1) (2026-04-09)

### Bug Fixes

* bypasses DOMPurify entirely for trusted content (bc6b70db9199f985ce908688fc4e0ac16e05ec6e)
Fixes an issue where the handler partially sanitized HTML even when scripts were allowed. Bypassing DOMPurify completely ensures that inline event handlers and other required attributes are preserved, allowing JavaScript to execute reliably when the caller explicitly trusts the content.

## [3.3.0](https://github.com/D1g1talEntr0py/transportr/compare/v3.2.2...v3.3.0) (2026-04-09)

### Features

* add allowScripts option to getHtmlFragment (806476bea43b1a74c4df5e6b89d2509e3d5ebb90)
Introduces a new `allowScripts` option to `getHtmlFragment()` that controls whether DOMPurify strips `<script>` tags from HTML fragment responses. By default, scripts are stripped, ensuring safety for cross-origin content. When `allowScripts: true` is provided, DOMPurify preserves `<script>` elements and their attributes, suitable for trusted same-origin fragments.

As part of this enhancement, DOMPurify initialization is refactored. The lazy `domReady` promise now imports and caches the DOMPurify instance, eliminating the previous chain of separate getter functions. A new `handleHtmlFragmentWithScripts` handler is added to support this feature, and comprehensive tests are included to verify script-stripping behavior, script preservation, and the continued sanitization of inline event handlers.

## [3.2.2](https://github.com/D1g1talEntr0py/transportr/compare/v3.2.1...v3.2.2) (2026-04-09)

### Bug Fixes

* **build:** add handling of export 'as' format for IIFE scripts (e7d1857d664196a8fd29352fde320f729645bda8)

## [3.2.1](https://github.com/D1g1talEntr0py/transportr/compare/v3.2.0...v3.2.1) (2026-04-09)

### Bug Fixes

* **build:** assign modules to 'globalThis' when generating IIFE output (fb1a54344ccc4a94f0b719dc6c0970ff804668f3)

## [3.2.0](https://github.com/D1g1talEntr0py/transportr/compare/v3.1.5...v3.2.0) (2026-04-09)

### Features

* add IIFE build support and exports (0fc9585da39db7abdd5ba4301ab4d4e8bc201a71)
Configures tsconfig and workspace settings to support IIFE builds, and adds the corresponding export maps to package.json.


### Miscellaneous Chores

* **release:** 3.1.0 [skip ci] (84e47e41486e07f27af0aecb463f30df63475920)
## [3.1.0](https://github.com/D1g1talEntr0py/transportr/compare/v3.0.3...v3.1.0) (2026-04-09)

### Features

* add IIFE build support and exports (0fc9585da39db7abdd5ba4301ab4d4e8bc201a71)
Configures tsconfig and workspace settings to support IIFE builds, and adds the corresponding export maps to package.json.

### Miscellaneous Chores

* align version with last published package after history reset (9dc31a6cbd91130a8f7d0132fc2ef4c41fa52dec)
* more fun with the lockfile (b8f25c3c87a5c091fd45975d4e2e659564652053)

### Build System

* **deps:** update dependencies (240f5449ee07bac9f73c11c10810616617d85310)
Updates various dev dependencies including vitest, typescript-eslint, and tsbuild, alongside the corresponding lockfile updates.


### Build System

* **deps:** update dependencies (240f5449ee07bac9f73c11c10810616617d85310)
Updates various dev dependencies including vitest, typescript-eslint, and tsbuild, alongside the corresponding lockfile updates.

* fail fast if computed version already exists on npm (b5d6c1f122f87faa99f67db93b720e8f04816756)

### Continuous Integration

* add workflow_dispatch trigger to publish workflow (c9ce2fffbbcf5fd8523915a067a6b59a36d8c4bf)

## [3.1.0](https://github.com/D1g1talEntr0py/transportr/compare/v3.0.3...v3.1.0) (2026-04-09)

### Features

* add IIFE build support and exports (0fc9585da39db7abdd5ba4301ab4d4e8bc201a71)
Configures tsconfig and workspace settings to support IIFE builds, and adds the corresponding export maps to package.json.


### Miscellaneous Chores

* align version with last published package after history reset (9dc31a6cbd91130a8f7d0132fc2ef4c41fa52dec)
* more fun with the lockfile (b8f25c3c87a5c091fd45975d4e2e659564652053)

### Build System

* **deps:** update dependencies (240f5449ee07bac9f73c11c10810616617d85310)
Updates various dev dependencies including vitest, typescript-eslint, and tsbuild, alongside the corresponding lockfile updates.

## [3.0.3](https://github.com/D1g1talEntr0py/transportr/compare/v3.0.2...v3.0.3) (2026-04-07)

### Bug Fixes

* restores direct body parameter for request methods (a106100d6a7ba87e327a9823e32f692fe6c0fa9c)
Addresses a regression introduced during the TypeScript conversion where the signatures for body-accepting methods (POST, PUT, PATCH, DELETE) were inadvertently removed.
Restores the ability to pass the request body as a direct parameter rather than forcing it inside an options object, improving developer ergonomics and ensuring backwards compatibility.
Centralizes the overload resolution logic into a shared helper to cleanly resolve path, body, and options arguments.

## [3.0.2](https://github.com/D1g1talEntr0py/transportr/compare/v3.0.1...v3.0.2) (2026-04-07)

### Bug Fixes

* **deps:** reinstall project to finally address CVE-2026-39363 (e3b3f67cd99735d6c32b58c78e376852f32858ea)

## [3.0.1](https://github.com/D1g1talEntr0py/transportr/compare/v3.0.0...v3.0.1) (2026-04-07)

### Bug Fixes

* update dependencies to resolve CVE-2026-39363 (4858b094e3a88858eb60113ba706b53e451c6158)
Updates vitest and related dev dependencies to their newest versions to resolve a security vulnerability in a transient dependency (Vite). Includes routine updates for other development dependencies.


### Miscellaneous Chores

* add explicit type annotation to defaultOrigin (c938eb124fcb82e539af8f4e0ba02c16ddd39193)
Improves type safety and predictability by declaring a clear string type for the origin constant.

* **docs:** revise feature comparison (9daaa2457e71ce3b2e34210de871550bb0e824cf)

### Build System

* enable isolatedDeclarations in tsconfig (3a51dae3d455d01a522fa7464255b9e16ce6bf22)
Enhances build performance and compatibility with transpilers by enforcing isolated declaration generation.

## [3.0.0](https://github.com/D1g1talEntr0py/transportr/compare/v2.2.1...v3.0.0) (2026-04-05)

### ⚠ BREAKING CHANGES

* Renamed submodule paths: headers->request-header, methods->request-method, media-types->content-type, response-headers->response-header.
Renamed exported symbols: HttpRequestHeader->RequestHeader, HttpRequestMethod->RequestMethod, HttpMediaType->ContentType, HttpResponseHeader->ResponseHeader.
Renamed static properties: RequestEvents->RequestEvent, RequestModes->RequestMode, RequestPriorities->RequestPriority, RedirectPolicies->RedirectPolicy.

### Features

* add concurrent request helpers (4980696752ef8d8719e8f7abcc69f65934e63a40)
Introduces `Transportr.all()` for promise resolution of multiple requests and `Transportr.race()` for racing requests with automatic abortion of losing requests.

* add download progress tracking (bedbd0cfef36cece3c936f0dd0cd52f9feb3f76c)
Supports passing an `onDownloadProgress` callback in request options to track byte loading progress on responses returning a body stream.

* add NDJSON streaming (4fb5a5bc78ddd4a615f1ebc081be980631d2ff4c)
Introduces `getJsonStream<T>()` to parse Newline Delimited JSON feeds from an `application/x-ndjson` response stream into an `AsyncIterable<T>`.

* add SSE streaming (a649391f01e4a90a143bd1a10f1560b743573762)
Introduces `getEventStream()` method to parse Server-Sent Events (SSE) from the `text/event-stream` response into an `AsyncIterable<ServerSentEvent>`.

* add typed event handlers (13e2118c69e8e66caca14e7d336306bece11de3d)
Enhances the `register()` method to support strongly-typed event data payloads based on the specific event name being requested.

* add upload progress tracking (4e79faf80c619060290f17832d82bbf88108c104)
Supports passing an `onUploadProgress` callback in request options to track progress continuously when requests have a supported payload size.

* rename submodules, symbols, and static properties (e98a49e9d32f1c1918341711436c190fd171558a)
Renames exported constant submodules for clarity and consistency.

* support safe results tuples via unwrap flag (66325e1d155fd89b9190438044d61e096eaead1e)
Adds a new `unwrap: false` request option returning errors safely as `Result<T>` tuples `[true, data]` or `[false, error]` to avoid try/catch blocks.


### Code Refactoring

* improve options configuring and hooks evaluation (a1f351220a5f5d5f3236616176747c9c27769f8a)
Refactors how request defaults and instance-level properties merge options like search parameters, hooks, and headers. Also adds configuration helper hooks.

* omit HttpError dependency bounds (3f21ace415eb94486b9d4640606707a1b560b902)
Refines isolated import statements for purely explicit types directly exporting HttpError appropriately.

* simplify base URL construction (695586e4fd0f69f938dfb7e22a9bf17983651fe7)
Streamlines origin defaults globally across instance initializations and tests.


### Documentation

* update readme for v3.0 features and migrations (edcb56ce6fca02de4929a9dc28e9de11bfb8165c)
Revamps the README with details on the new v3.0 capabilities, including streaming, progress tracking, concurrent requests, and safe results. Also adds a migration guide for moving from v2 and updates feature comparisons.


### Styles

* add editorconfig (8c23fd68716956717eafe1c6c089fb614ed6bf55)
Adds a standard .editorconfig file to ensure consistent line endings, charset, and indentation styles across all project files.


### Tests

* add response handler jsdom exception tests (b420c84f1845dd185f7b828715974c4cf2456834)
Configures Vitest scenarios handling JSDOM dependencies specifically checking error instances when JSDOM is entirely missing.

* configure vitest environment for fetch mocks (dab6318b7c33dc1073cb2e87d55fc982656dbfb2)
Improves explicit mock response typings internally in tests avoiding implicit errors via type casting for globally overridden APIs like fetch.


### Build System

* **deps:** update tldts and baseline-browser-mapping (f1c90bfe16a56158ce72fe1b0013200f708676c6)
Updates internal dependencies in pnpm-lock.yaml to their latest patch versions to ensure security and stability.

## [2.2.1](https://github.com/D1g1talEntr0py/transportr/compare/v2.2.0...v2.2.1) (2026-04-04)

### Bug Fixes

* **deps:** update subscribr dependency to address security issues via Dependabot (0a04a16e34daaae749927b4893f15a972d4eb5e0)

### Miscellaneous Chores

* adjust typescript configuration and vs code settings (c1f28dff23025853f236fa380bc4f6e0ec26dd8c)
Updates `tsconfig.json` to use module preservation and stable type ordering, and refines cases for standard libraries. Updates `.vscode` configuration to point correctly to the local typescript SDK path.

* **deps-dev:** update essential dev dependencies (b94738075ce674d7e65952433cd553fa7af0bc35)
Bumps various development dependencies including TypeScript build tools, type definitions, and ESLint plugins. Updates the lockfile alongside package.json changes.


### Tests

* remove vitest ui script (7d894526ffb17345986375d3700f53b42ba5a2bb)
Drops the `test:ui` script from package.json.


### Build System

* auto-include changelog in releases (fd40332bd99c6b3a2ae5f260e9b7afcf0902665b)
Adds `CHANGELOG.md` to the package distribution files to ensure it gets packaged and published to npm.


### Continuous Integration

* fix the versioning system that was broken by attempting to fix the fact that a refactor doesn't change the version (3b0642134714bd634ae11f8a3d4f4695ea25c953)

## [2.2.0](https://github.com/D1g1talEntr0py/transportr/compare/v2.1.2...v2.2.0) (2026-03-31)

### Features

* **docs:** expand package manager installation snippets (caea4a7d21067bd248f6cadc118010d91c28c59b)
Adds missing installation commands for native npm and yarn to the README explicitly, ensuring compatibility statements for multiple ecosystems.


### Bug Fixes

* **deps:** update dependencies to address CVE-2026-33228 (67315abc69d4e9ca5d93ea7543d7149c42e616d8)
Upgrades the transitive dependency `flatted` to 3.4.2 to fix a prototype pollution vulnerability (CWE-1321). This update also includes a major version bump for TypeScript to v6.0.2, alongside several other development dependency bumps such as vitest, eslint plugins, and pnpm.

* **license:** change license from ISC to MIT (597c7c4414c8403ecdc4105c9250356b63faaf81)
Transitions the project license to MIT, updating the LICENSE file, the metadata field in `package.json`, and the visual status badge in the documentation.


### Code Refactoring

* **config:** simplify compilation settings for TypeScript 6 (6d232397646a323241e094e3b723976e67be4786)
Removes historically explicit configuration options from `tsconfig.json` that are either default behavior or obsolete in TypeScript 6. Scope is securely narrowed to explicitly include and target the `./src` directory.


### Documentation

* consolidate ai agent instructions (aaeccb9ea8be76a2524b86df51564cb3599de7d1)
Deletes the separate `AGENTS.md` file and rolls its relevant details and guidelines directly into `.github/copilot-instructions.md`. This centralizes architectural conventions, code formatting rules, testing guidelines, and new feature details (e.g., retries, lifecycle hooks, and XSRF protection) for AI coding assistants.

* update readme with cdn usage and submodule documentation (fa18f735cea5ce79763d127fff09332317f17f55)
Expands the project README to clarify native browser and CDN usage without bundlers through an import map. Adds new sections that detail submodules for HTTP constants (e.g., headers, methods, media-types) to make the code examples and documentation more comprehensive and usable.


### Build System

* **deps:** update dependencies and package manager settings (1d2faaadb889fd71ff6c37f898de70a090df586b)
Removes the explicit `auto-install-peers=false` configuration from `.npmrc` and enables `autoInstallPeers: true` in the `pnpm-lock.yaml` settings. Updates the pnpm package manager version to 10.32.1 and bumps various dependencies, including `@d1g1tal/media-type`, `@d1g1tal/subscribr`, and development tools like `eslint`, `@typescript-eslint/eslint-plugin`, and `jsdom`.


### Continuous Integration

* update github actions workflows (0f2108390b52fb66aa25a2f337616efb45bec339)
Updates GitHub Actions to use newer action versions, modernizes the `pnpm-setup` and `setup-node` tasks, and removes the environment variable `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24`. Additionally, modifies the publishing workflow to properly install the latest `npm` version instead of clearing the auth token.

## [2.1.2](https://github.com/D1g1talEntr0py/transportr/compare/v2.1.1...v2.1.2) (2026-03-14)

### ⚠ BREAKING CHANGES

* Transportr.MediaType, Transportr.RequestMethod, Transportr.RequestHeader,
Transportr.ResponseHeader, and Transportr.CachingPolicy static properties have been removed.

Import constants directly from the package submodule paths instead:
- import { HttpMediaType } from '@d1g1tal/transportr/media-types'
- import { HttpRequestMethod } from '@d1g1tal/transportr/methods'
- import { HttpRequestHeader } from '@d1g1tal/transportr/headers'
- import { HttpResponseHeader } from '@d1g1tal/transportr/response-headers'

### Code Refactoring

* remove static enum properties from Transportr class (8cde6bdddb5c00ed858517a938689099a02d1b7c)

## [2.1.1](https://github.com/D1g1talEntr0py/transportr/compare/v2.1.0...v2.1.1) (2026-03-14)

### Bug Fixes

* **ci:** fix the conflict for auto installing peer dependencies (23302387f160e55a60d775ffeb6f7ec4127721f6)

## [2.1.0](https://github.com/D1g1talEntr0py/transportr/compare/v2.0.0...v2.1.0) (2026-03-14)

### Features

* lower Node.js requirement to v20 and make jsdom optional (94dbcabeec9de2674f00b1c10cde6b48273d7a69)
Reduces the minimum required Node.js version from 22.0.0 to 20.0.0 to broaden compatibility. Makes `jsdom` an optional peer dependency, ensuring users are only required to install it if they utilize DOM-specific parsing features. Incorporates lazy-loading for DOMPurify and standardizes the JSDOM URL environment.


### Code Refactoring

* replace custom enums with native string literals (c51a0dcdfeef4b5eda2aa1e1fe475e540b41a1e9)
Simplifies the codebase by stripping out internal `HttpMediaType`, `HttpRequestMethod`, `HttpRequestHeader`, and `HttpResponseHeader` abstractions. Instead, the implementation now leverages native string literals natively supported by JavaScript, reducing overhead and streamlining type checks.


### Documentation

* correct TypeScript version in changelog (d196f4a315ec366397d7677fc5b8930f24930dc8)
Fixes typos in the CHANGELOG that referenced an incorrect 'TypeScript 6' version, ensuring accurate historical logs.


### Miscellaneous Chores

* add .npmrc to set auto-install-peers=false (21393af89a95c63dcbc003bf37804977728537e0)

### Tests

* modify tests to be compatible with Node 22 (71669f94854a1229bfe9c30d7f3dc0654b782fce)

### Build System

* expose package submodules and introduce release script (b119ef8f2c3a8365a71119a95e4ce3be3574846b)
Expands the package's module definitions by exposing distinct exports for headers, methods, and media-types. Adds a dedicated minified release build command to optimize the final artifact.


### Continuous Integration

* stop ignoring the config.ts for the test API key as it is just a placeholder now (a581ecc4ebbdf7661822412c8d26b9707b52d7ab)
* update the secret key (85673375cf8338f72ea0d9f4154bf61cb08179c7)

## [2.0.0](https://github.com/D1g1talEntr0py/transportr/compare/v1.4.4...v2.0.0) (2026-03-13)

### ⚠ BREAKING CHANGES

* Complete rewrite from JavaScript to TypeScript.

Source rewrite:
- AbortSignal → SignalController using native AbortController.any() and AbortSignal.timeout()
- ParameterMap class eliminated; options processing uses shallow merge with deep merge only for headers/searchParams
- Response handlers extracted to response-handlers.ts with DOMPurify sanitization
- Lazy JSDOM auto-import for Node.js DOM handler support
- contentTypeHandlers changed from handler-keyed Map to content-type-keyed array with MediaType.matches()
- MediaType caching with LRU eviction (100 entries)
- All modules use named exports instead of default exports

Type system:
- Branded types: JsonString<T>, JsonValue<T> for type-safe serialization
- TypedResponse<T> extending Response with typed json() method
- TypedHeaders with strongly-typed header names and AuthorizationScheme validation
- RequestOptions discriminated union based on method type (body allowed/disallowed)
- Recursive JSON types: Json, JsonPrimitive, JsonArray, JsonObject
- Utility types: Prettify<T>, LiteralUnion<T>

New utilities (utils.ts):
- serialize<T>() with branded JsonString<T> return type
- isRawBody() for FormData/Blob/ArrayBuffer/ReadableStream detection
- isObject(), isString() type predicates
- objectMerge(), getCookieValue()
- Removes @d1g1tal/chrysalis dependency

API changes:
- post(path, options) signature (body now in options)
- DELETE added to requestBodyMethods
- registerContentTypeHandler()/unregisterContentTypeHandler() public API
- Instance destroy() and static unregisterAll() teardown methods
- Enhanced HttpError with url, method, timing properties
- handleImage returns HTMLImageElement instead of blob URL string
- HTML selector support on getHtml() and getHtmlFragment()

### Features

* rewrite source in TypeScript with full type system (b4f219ce9b91b814943664301af0699fe3f31061)

### Documentation

* add release process, agent guidelines, and update README (584594ba5dd37d1a33e24547507d3e3ccf9da044)
- Add docs/release-process.md with semantic-release workflow documentation
- Add AGENTS.md with AI agent coding standards and protocols
- Update README.md for TypeScript API and new features
- Update LICENSE


### Miscellaneous Chores

* migrate build tooling to TypeScript 5.9 and Vitest 4 (7cca59051a0106ab19975bd4496bf7f037a5b912)
- Replace .eslintrc.json with ESLint flat config (eslint.config.js)
- Remove esbuild.js and jsconfig.json in favor of tsconfig.json
- Add vitest.config.ts with dual-project setup (unit/integration)
- Add pnpm-workspace.yaml
- Remove @d1g1tal/chrysalis dependency
- Add dompurify, jsdom dependencies
- Update @d1g1tal/media-type to v6, @d1g1tal/subscribr to v4
- Update .gitignore and .vscode/settings.json


### Tests

* add comprehensive TypeScript test suite (1934c956c43992497ba70360f02fc3da38fe87bc)
- Rewrite all existing JS tests in TypeScript with Vitest 4
- Add test setup (tests/scripts/setup.ts) with URL.createObjectURL/revokeObjectURL mocks
- Add test config (tests/scripts/config.ts) with mockapi.io integration key

New test files:
- retry.test.ts: exponential backoff, custom delay, status codes, network errors
- hooks.test.ts: beforeRequest, afterResponse, beforeError at global/instance/request scope
- browser-environment.test.ts: DOM-specific behavior validation
- environment-specific.test.ts: Node.js vs browser environment detection
- response-handlers.test.ts: JSON, HTML, XML, script, CSS, blob, image, stream handlers
- signal-controller.test.ts: SignalController lifecycle, timeout detection, destroy cleanup
- signal-controller-cleanup.test.ts: memory leak prevention, controller Set management
- request-options-optimization.test.ts: shallow vs deep merge, raw body detection
- mediatype-caching.test.ts: LRU eviction, cache hit/miss behavior
- utils.test.ts: serialize, isRawBody, isObject, objectMerge, getCookieValue
- network-integration.test.ts: real HTTP calls to mockapi.io


### Continuous Integration

* add GitHub Actions workflows and semantic-release (2f2809b53b318af2dc41084e858547db022c1cee)
- ci.yml: lint, type-check, build, unit tests on Node.js 22, 24, 25 with Codecov upload
- integration.yml: integration tests against mockapi.io on main push
- publish.yml: automated semantic-release with npm provenance attestation
- .releaserc.json: conventional commits, changelog generation, npm publish, GitHub releases
- .githooks/commit-msg: git hook enforcing Conventional Commits format
- .github/copilot-instructions.md: AI assistant project context
