# Contributing to `sarfiaroui-oss/remotion`

Welcome! Whether you are a human contributor or an automated coding agent, all pull requests to `sarfiaroui-oss/remotion` follow a strict, evidence-driven engineering workflow designed to keep `main` production-ready at all times.

## 1. Workflow Rules for Contributors & AI Agents

1. **Branch Isolation**: Create one focused feature branch per task or feature ID. Keep changes scoped to dedicated feature directories and avoid uncoordinated edits to shared root files (`bun.lock`, root `tsconfig.json`) unless strictly required.
2. **Use Bun & `bunx`**: Install dependencies with `bun install --frozen-lockfile --ignore-scripts` and invoke workspace binaries with `bunx` (never `npx`).
3. **Coding Style**: Follow `AGENTS.md`—prefer explicit nullable types (`T | null`) over optional properties (`?:`) on internal TypeScript interfaces, keep helpers composable rather than over-fragmented, and format with `bunx oxfmt`.
4. **Master Tracker Safety**: Roadmap tracker issues `#1` and `#2` stay open across many PRs.
   - **Always reference** them with `Part of #1` or `Part of #2`.
   - **Never use** auto-closing keywords targeting `#1` or `#2` (CI will reject the PR automatically).

## 2. Four-Layer 100% Production Completion Checklist

Every feature PR must be complete across all four layers before marking Ready for Review (see `docs/engineering/verification.md` for full details):

1. **Layer 1 (Data & Migrations)**: Versioned SQL migrations in `core/database/migrations/*.sql` and live SQLite/SQL repository implementations—no mock-only in-memory storage.
2. **Layer 2 (Domain, Crypto & Resilience)**: Real `node:crypto` primitives (`HMAC-SHA256`, `AES-256-GCM`, `Ed25519`, `SHA-256`) with validated env secrets, strict tenant isolation, rate limiting, circuit breakers, optimistic locking, atomic `Idempotency-Key` in-flight coalescing, and immutable ledgers where applicable.
3. **Layer 3 (Fail-Closed Auth & API)**: Server-side auth via `core/auth/remotion_auth_guard.ts` (never reading spoofable `x-tenant-id`, `x-actor-id`, `x-roles`, or `x-permissions` headers directly), dedicated Zod validation schemas, and documented slug/route aliases.
4. **Layer 4 (Mounted Interactive UI & Tests)**: Interactive CRUD UI mounted in the live app and verified with both positive and negative automated tests.

## 3. Zero-Shortcut Policy

The following shortcuts are strictly prohibited and enforced by `scripts/ci/verify-pr-evidence.mjs`:
- Adding `.skip(` or `.only(` to tests.
- Adding `continue-on-error: true` to GitHub Actions workflows.
- Leaving unresolved `TODO` or `FIXME` comments in added source lines.
- Reading raw spoofable identity/role headers directly in API handlers.
- Using non-cryptographic placeholder hashes (FNV-1a, MD5) or hardcoded fallback secrets.
- Merging with failing, skipped, or zero executed tests.

## 4. Required PR Evidence

Every non-draft pull request must use `.github/pull_request_template.md` and populate all five required sections:
- `## Summary` (including `Part of #<tracker> (<FEATURE_IDs>)`)
- `## Acceptance Evidence` (concrete mapping of requirements to files and verified outputs)
- `## Negative-Case / Before-Fix Proof` (reproducible proof that invalid/unauthorized/race cases fail closed)
- `## Exact Commands & Results` (verbatim commands and observed pass counts)
- `## Verification Checklist` (all 8 items checked `[x]`—unchecked items fail CI)

Run the local verification commands in `docs/engineering/verification.md` before pushing:

```bash
bun test
bunx tsc --noEmit --strict
bunx oxfmt core scripts/ci --check
node scripts/ci/run-tests-json.mjs --out /tmp/remotion-test-report.json scripts/ci/verify-pr-evidence.test.ts core/auth/remotion_auth_guard.test.ts
git diff origin/main...HEAD > /tmp/pr.diff
node scripts/ci/verify-pr-evidence.mjs --pr-body /tmp/pr-body.md --test-report /tmp/remotion-test-report.json --diff /tmp/pr.diff
```

## 5. Governance References

- `docs/engineering/verification.md` — Baseline commands and 4-layer production standard
- `docs/engineering/incidents.md` — Durable incident & root-cause catalog
- `docs/engineering/controls.md` — Inventory of CI gates, `CODEOWNERS`, and branch protection scripts
