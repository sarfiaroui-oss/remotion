# Verification & Production Readiness Standard

This document defines the mandatory local and CI verification baseline for `sarfiaroui-oss/remotion`. Every pull request—whether authored by a human contributor or an AI agent—must pass all four production layers and provide reproducible command evidence before merge.

## 1. Local and CI commands

Use Bun 1.4.3 and Node from the repository checkout. Supply the reviewed PR body at `/tmp/pr-body.md` and fetch the actual target branch first. For stacked changes set BASE to the corresponding remote branch.

```bash
bun install --frozen-lockfile --ignore-scripts
git diff "${BASE:-origin/main}...HEAD" > /tmp/pr.diff
node scripts/ci/verify-pr-evidence.mjs --pr-body /tmp/pr-body.md --diff /tmp/pr.diff
node scripts/ci/check-foundation.mjs
bun core/platform/studio.e2e.ts
```

Point CHROME_BIN at the system Chrome executable or install the matching browser with `bunx playwright install chromium`. The Foundation command reads the Git index. Stage new files first. It checks formatting, both shared TypeScript projects, every isolated project, discovered suites and their structured results. It also requires at least 85% aggregate executable line coverage from the LCOV report. A missing required suite, a skipped case or an inconsistent test count fails the gate. The same command bundles the Bun server and checks the packaged migrations. The browser test uses a disposable local database and ephemeral credentials. See [service operations](foundation.md).

Run the monorepo checks separately. Install the platform dependencies from the Install and Test workflow, including Go, PHP and the sample media. Generate the workspace types before checking a clean tree.

```bash
bun run build
(cd packages/template-element-library && bunx react-router typegen)
(cd packages/canvas-capture-extension && bunx --bun wxt prepare)
bun run typecheck
bun run test
bun run stylecheck
```

Report external-service coverage separately from local results. Keep credentials out of pull request logs.

## 2. Four-Layer 100% Production Completion Checklist

No feature or remediation PR is complete unless all four architectural layers are fully implemented, wired, and verified:

### Layer 1 — Persistent Storage & Migrations
- Dedicated versioned SQL migration files under `core/database/migrations/*.sql` (no ad-hoc schema mutation buried in request handlers).
- Live SQLite / SQL repository implementations backed by real parameterized queries, foreign keys, and indexes—no in-memory-only mock maps masquerading as persistence.
- Idempotent migration runner tested against a fresh database instance.

### Layer 2 — Domain Logic, Cryptography & Resilience
- Real `node:crypto` primitives only: `HMAC-SHA256`, `AES-256-GCM`, `Ed25519`, and `SHA-256` with environment-validated secrets (no FNV-1a, MD5, static fallback keys, or stubbed verifiers).
- Strict multi-tenant isolation enforced on every query and mutation.
- Rate limiting, circuit breakers, optimistic locking (version/ETag checks), atomic in-flight request coalescing for `Idempotency-Key`, and immutable append-only audit/event ledgers where applicable.

### Layer 3 — Fail-Closed API, Auth & Validation
- Fail-closed server-side authentication and authorization via `core/auth/remotion_auth_guard.ts`.
- Never trust raw spoofable HTTP headers (`x-tenant-id`, `x-actor-id`, `x-roles`, `x-actor-roles`, `x-permissions`, `x-actor-permissions`) directly in API handlers.
- Dedicated Zod request/response validation schemas on every route, explicit HTTP status codes (`400`, `401`, `403`, `404`, `409`, `429`), and documented slug/route aliases where required.

### Layer 4 — Mounted Interactive UI & Full-Stack Verification
- Interactive CRUD UI components actually mounted and wired into the application routes/views (never orphaned or unmounted component files).
- End-to-end positive and negative tests covering persistence, auth rejection, tenant boundary enforcement, concurrency/idempotency races, and UI state transitions.

## 3. Master Tracker Safety Rules

Master roadmap trackers (`#1` and `#2`) remain open across multiple feature PRs.

- **Always use** `Part of #1` or `Part of #2` in PR descriptions and commit trailers.
- **Never use** GitHub auto-close keywords (`close`, `closes`, `closed`, `fix`, `fixes`, `fixed`, `resolve`, `resolves`, `resolved`) targeting `#1` or `#2`.
- `scripts/ci/verify-pr-evidence.mjs` enforces this rule automatically on every non-draft pull request and fails the `Remotion Policy` job if a master tracker auto-close pattern is detected.

## 4. Mandatory Positive & Negative Test Proof

Every PR must include both:
1. **Positive-Case Proof**: Demonstrates the happy path works end-to-end with real persistence, real cryptography, and validated outputs.
2. **Negative-Case / Before-Fix Proof**: Demonstrates that invalid inputs, unauthenticated/unauthorized callers, cross-tenant access attempts, spoofed headers, race conditions, or previously broken edge cases fail closed with the expected error code and state preservation.

Tests containing `.skip(`, `.only(`, unresolved `TODO`/`FIXME` markers, or `continue-on-error: true` in workflow files are automatically rejected by CI.
