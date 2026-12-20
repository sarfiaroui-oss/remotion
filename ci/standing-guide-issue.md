# Standing Engineering Governance Guide — `sarfiaroui-oss/remotion`

This standing issue is the canonical governance reference for all human contributors and AI coding agents working in `sarfiaroui-oss/remotion`. It summarizes the mandatory verification standards, security boundaries, and pull request rules enforced on `main`.

## 1. Master Tracker Safety (Non-Negotiable)

Master roadmap issues (`#1` and `#2`) track multi-PR feature epics and **must never be auto-closed** by individual feature pull requests.

- **Always use**: `Part of #1 (<FEATURE_IDs>)` or `Part of #2 (<FEATURE_IDs>)`
- **Never use**: GitHub auto-closing keywords targeting `#1` or `#2`
- Automated enforcement: `scripts/ci/verify-pr-evidence.mjs` fails the `Remotion Policy` job if any auto-close keyword targets `#1` or `#2`.

## 2. Four-Layer 100% Production Standard

Every feature PR must be complete across all four layers (see `docs/engineering/verification.md`):

1. **Layer 1 — SQL Migrations & Persistence**: Versioned SQL migrations in `core/database/migrations/*.sql` and live SQLite/SQL repository implementations.
2. **Layer 2 — Cryptography, Isolation & Resilience**: Real `node:crypto` primitives (`HMAC-SHA256`, `AES-256-GCM`, `Ed25519`, `SHA-256`) with env-validated secrets, strict tenant isolation, rate limiting, circuit breakers, optimistic locking, atomic `Idempotency-Key` coalescing before DB reads, and immutable ledgers where required.
3. **Layer 3 — Fail-Closed Auth & Validated APIs**: Server-side auth enforced via `core/auth/remotion_auth_guard.ts`, zero direct reads of spoofable raw identity/role headers (`x-tenant-id`, `x-actor-id`, `x-roles`, `x-permissions`), and Zod-validated routes with documented slug aliases.
4. **Layer 4 — Mounted Interactive UI & Full-Stack Tests**: Interactive CRUD UI mounted in the live app, backed by both positive and negative/before-fix automated tests.

## 3. Mandatory Verification Commands

```bash
bun install --frozen-lockfile --ignore-scripts
bun test
bunx tsc --noEmit --strict
bunx oxfmt core scripts/ci --check
node scripts/ci/run-tests-json.mjs --out /tmp/remotion-test-report.json scripts/ci/verify-pr-evidence.test.ts core/auth/remotion_auth_guard.test.ts
git diff origin/main...HEAD > /tmp/pr.diff
node scripts/ci/verify-pr-evidence.mjs --pr-body /tmp/pr-body.md --test-report /tmp/remotion-test-report.json --diff /tmp/pr.diff
```

## 4. Active CI & Security Controls

- **Required Status Check**: `Remotion Verification Gate` (`.github/workflows/remotion-verification-gate.yml`)
- **PR Evidence & Diff Gate**: `scripts/ci/verify-pr-evidence.mjs` blocks `.skip`/`.only`, `continue-on-error: true`, unresolved `TODO`/`FIXME`, spoofable identity/role headers, weak hashes (FNV-1a/MD5), unchecked PR checklist items, missing template sections, and failing/skipped/zero tests.
- **Code Ownership**: `CODEOWNERS` protects `.github/workflows/`, `scripts/ci/`, `ci/`, `docs/engineering/`, `core/auth/`, `AGENTS.md`, and `CONTRIBUTING.md`.
- **Branch Ruleset**: `ci/main-rules.json` (applied via `ci/protect-main.sh`) enforces PR review, code owner review, `Remotion Verification Gate`, no force pushes, and no branch deletion on `main`.

## 5. Key Repository References

- `docs/engineering/verification.md` — Local & CI baseline and 4-layer checklist
- `docs/engineering/incidents.md` — Durable incident & root-cause catalog (`INC-001` through `INC-005`)
- `docs/engineering/controls.md` — Complete controls inventory
- `CONTRIBUTING.md` — Contributor & AI-agent workflow rules
- `.github/pull_request_template.md` — Required PR template
