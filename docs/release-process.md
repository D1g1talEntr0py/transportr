# Release Process

## Overview

[@d1g1tal/transportr](https://www.npmjs.com/package/@d1g1tal/transportr) uses [semantic-release](https://github.com/semantic-release/semantic-release) with Conventional Commits. [.releaserc.json](../.releaserc.json) configures the Angular preset, breaking changes as major, and `refactor` as patch. Only `main` is a release branch.

The user owns implementation commits. Do not stage, commit, push, tag, or publish on the user's behalf without explicit approval. **Do not manually edit `package.json`'s version or `CHANGELOG.md`**; the release workflow owns them.

## Step-by-Step: Making a Release

### 1. Write Code on a Feature Branch

```sh
git checkout -b feat/response-parsers
```

Use a current Node 24 patch or Node 26 and the packageManager-pinned pnpm. The package minimum is Node 24.0.0; development tools and optional jsdom can require newer patches (jsdom 31 needs 24.15.0+ on Node 24, or Node 26+).

### 2. Commit Using Conventional Commit Messages

After reviewing and validating the actual diff, the user makes commits with this format:

```text
type(optional-scope): description

- Explain the relevant change
- Include validation or compatibility context
```

Allowed types are `feat`, `fix`, `docs`, `style`, `refactor`, `test`, and `chore`. Use bulleted bodies and no Co-authored-by trailers. The following are **non-breaking** release classifications:

| Type | Bump | Example |
|---|---|---|
| `feat` | Minor | `feat(stream): add an NDJSON parser` |
| `fix` | Patch | `fix: preserve repeated query parameters` |
| `refactor` | Patch (custom rule) | `refactor: consolidate request hooks` |

Supported non-release types, without a breaking footer:

| Type | Example |
|---|---|
| `docs` | `docs: document parser selection` |
| `style` | `style: fix formatting` |
| `chore` | `chore: update dependencies` |
| `test` | `test: cover cross-entry consumer types` |

**Breaking changes require a concrete `BREAKING CHANGE:` footer.** With the configured Angular analyzer, a bang-only header such as `feat!: ...` does **not** trigger a release. A footer produces major with or without `!`; never rely on the bang alone.

For example (include only changes actually present in the commit):

```text
feat(api): simplify response decoding

- Add explicit parser chains and standalone safe results
- Move DOM conveniences to the /dom entry

BREAKING CHANGE: Request methods now use fixed positional arguments and automatic results are unknown. Replace get<T>() with get().json<T>() or getJson<T>(), replace unwrap with safe(), and import DomTransportr from /dom. Node.js >=24.0.0 is required.
```

The highest applicable bump across analyzed commits wins. A breaking footer can override an otherwise non-release type.

### 3. Push and Open a Pull Request

```sh
git push -u origin feat/response-parsers
```

The user opens a PR targeting `main`. [CI](../.github/workflows/ci.yml) runs on PRs to `main` and pushes to `main`:

| Job | Runtime | Gates |
|---|---|---|
| Unit Tests | Node 24 and 26 | Lint, source types, build, test/consumer-fixture types, unit tests |
| Integration Tests | Node 26 | Integration tests |
| Browser Tests | Node 26 / Chromium | `pnpm size`, Chromium tests, combined unit/integration/browser coverage, Codecov upload |

The browser job runs **`pnpm size` immediately after dependency installation**, before Chromium installation/tests. This creates fresh minified `dist` for `tests/iife-browser.test.ts` and enforces the **12,000 gzip-byte initial static ESM graph limit once on Node 26**. The original 8,000-byte target was not achieved. Optional chunks, root-reachable totals, subpath graphs, and self-contained IIFEs are reported separately, not added to that limit; there is no IIFE size gate or consumer tree-shaking claim. Automatic JSON requests also load MIME resolver/cache/media-type chunks outside the static graph.

All required checks must pass. Useful local equivalents (run builds sequentially, not concurrently):

```sh
pnpm lint
pnpm type-check
pnpm size
pnpm exec tsc --noEmit -p tests/tsconfig.json
pnpm test
pnpm test:browser
```

`pnpm test:browser` installs Chromium through its pre-script; Linux hosts may also need `pnpm exec playwright install --with-deps chromium`. Keep complete `dist` output for relative ESM chunks and classic-script packaging checks.

### 4. Merge to `main`

The user merges only after validation and release-message analysis. semantic-release reads the resulting commits on `main`, so:

- **Squash merge**: Preserve the concrete `BREAKING CHANGE:` footer in the final squash message. A PR title containing `!` is not sufficient.
- **Merge commit**: Keep the footer in the relevant implementation commit(s); do not rely on the merge subject alone.
- Feature-branch pushes do not automatically release. A successful CI run on `main` can release all eligible commits since the last release tag.

### 5. Automated Release (Hands-Off)

[Release](../.github/workflows/publish.yml) is triggered by successful completion of **CI** on `main`, with a same-repository/head-branch check. It checks out that CI run's exact SHA. It also supports manual `workflow_dispatch`; that is a release action, not a preview, and must not be used to bypass validation.

The release job uses `lts/*` Node, the `npm` environment, and npm Trusted Publishing/provenance:

1. Analyze commits since the last release and skip if no release is warranted.
2. Generate release notes, update `CHANGELOG.md`, and update the package version.
3. Prepare via lint, minified build, and package archive creation.
4. Commit the generated version/changelog with `[skip ci]` and create the release tag.
5. Publish through the configured exec plugin and create the GitHub release with its `d1g1tal-transportr-*.tgz` asset.

The npm plugin's direct publish is disabled; `.releaserc.json` delegates publication to the exec plugin. These prepare/publish stages belong to the release workflow, not routine local validation.

### 6. Verify

- Check [Transportr Actions](https://github.com/D1g1talEntr0py/transportr/actions) for CI and Release.
- Check [npm](https://www.npmjs.com/package/@d1g1tal/transportr) for the published version and provenance.
- Check [Transportr Releases](https://github.com/D1g1talEntr0py/transportr/releases) for release notes and the archive.

## Safe Release-Message Checks

For commit classification, use an isolated **read-only commit-analyzer probe**, loading the actual Angular preset and releaseRules from `.releaserc.json`. Match the analyzer dependency resolved by semantic-release, not an unrelated globally installed version. Check the exact prospective `main` commit messages, especially after squash editing.

Expected cases: footer → major; bang plus footer → major; bang alone → no release; ordinary `feat` → minor; `fix`/`refactor` → patch; ordinary `docs` → no release. Do not invoke the semantic-release lifecycle (including `--dry-run`) just to test message parsing, and do not run prepare/publish stages during validation.

## Troubleshooting

**No release was created after merging:**
- Check that CI succeeded on the relevant `main` SHA and the Release workflow ran.
- Check the actual commit messages, not just PR titles. Non-breaking docs/style/chore/test commits do not release; bang-only breaking subjects are insufficient with this analyzer.

**Wrong version bump:**
- Check whether a squash dropped the footer and whether another analyzed commit requests a higher bump. Verify the configured analyzer before merging; do not repair versions or changelogs by hand.

**npm publish failed:**
- Verify the `npm` environment exists in Transportr's GitHub Settings → Environments.
- Verify npm Trusted Publishing names `D1g1talEntr0py/transportr` and `publish.yml`, with the workflow's OIDC permissions.
