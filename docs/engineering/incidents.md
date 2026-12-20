# Engineering Incident & Root-Cause Catalog

This durable catalog records verified security, concurrency, data-integrity, and workflow findings discovered during live repository and snapshot audits of `sarfiaroui-oss/remotion`. Each entry documents the root cause, blast radius, permanent mitigation, and regression test requirement so these failure classes cannot recur.

---

## INC-001: Untrusted PR Execution Risk in Upstream `pull_request_target` Workflow

- **Status**: Mitigated via new hardened verification gate
- **Location**: `.github/workflows/discord.yml` (upstream workflow)
- **Root Cause**: The upstream `discord.yml` workflow triggers on `pull_request_target`, which executes in the context of the base repository with elevated token/secret access even for untrusted fork pull requests.
- **Impact**: High supply-chain and secret-exfiltration risk if untrusted PR metadata or code is ever evaluated under `pull_request_target`.
- **Permanent Mitigation**:
  - Introduced `.github/workflows/remotion-verification-gate.yml` triggered strictly on `pull_request` (unprivileged fork context), `push` to `main`, and `workflow_dispatch`.
  - Enforced least-privilege `permissions: contents: read` (plus `pull-requests: read` only on the policy job), SHA-pinned GitHub Actions, `step-security/harden-runner` (`egress-policy: audit`), `persist-credentials: false`, and `bun install --frozen-lockfile --ignore-scripts`.
- **Regression Control**: Required status check `Remotion Verification Gate` on `main` ruleset (`ci/main-rules.json`); `CODEOWNERS` protection on `.github/workflows/`.

---

## INC-002: Spoofable Raw HTTP Identity & Role Headers Trusted in `R09-F01` Prototype

- **Status**: Remediated & blocked by CI
- **Location**: Initial `R09-F01` API handler prototype
- **Root Cause**: Early route handlers read raw client-supplied HTTP headers (`x-tenant-id`, `x-actor-id`, `x-roles`, `x-actor-roles`, `x-permissions`, `x-actor-permissions`) directly from `req.headers` / `headers.get(...)` to establish caller identity and RBAC privileges.
- **Impact**: Complete authentication and multi-tenant authorization bypass—any unauthenticated client could impersonate an admin or read/mutate another tenant's records by setting request headers.
- **Permanent Mitigation**:
  - Centralized fail-closed server-side authentication and authorization in `core/auth/remotion_auth_guard.ts`, deriving verified actor, tenant, roles, and permissions strictly from cryptographically verified tokens/sessions.
  - Added `FORBIDDEN_SPOOFABLE_HEADER` static diff check to `scripts/ci/verify-pr-evidence.mjs` blocking any added production code reading spoofable identity/role headers.
- **Regression Control**: `core/auth/remotion_auth_guard.test.ts` and `scripts/ci/verify-pr-evidence.test.ts` execute on every PR in `Remotion Verification Gate`.

---

## INC-003: Concurrent `Idempotency-Key` Race Returning Intermediate `QUEUED` Checksum

- **Status**: Remediated & regression-tested
- **Location**: Batch/job submission idempotency pipeline
- **Root Cause**: Concurrent requests sharing the same `Idempotency-Key` performed a database lookup *before* checking the in-process `inFlightByKey` coalescing map. When two or more callers arrived while the first request was still executing, racing callers observed an uncommitted or intermediate `QUEUED` row and returned an unstable/intermediate checksum instead of awaiting the single authoritative execution result.
- **Impact**: Non-deterministic API responses, duplicate downstream work, and broken idempotency guarantees under parallel load.
- **Permanent Mitigation**:
  - Perform atomic `inFlightByKey` lookup and registration *before* any database read or write, coalescing concurrent callers onto the same promise so all callers receive the identical finalized response and checksum.
  - Enforce database-level unique constraints on `(tenant_id, idempotency_key)` as a durable cross-process backstop.
- **Regression Control**: Mandatory 25-way concurrent `Idempotency-Key` race regression test verifying identical status, payload, checksum, and single execution count.

---

## INC-004: Missing SQL Migrations, Shared-File Merge Conflicts, and Unmounted UI

- **Status**: Mitigated by 4-layer standard & isolation rules
- **Location**: Feature branches touching persistence, root config (`bun.lock`, root `tsconfig.json`), and UI components
- **Root Cause**:
  1. Schema definitions lived inline in TypeScript bootstrap helpers instead of versioned SQL migration files.
  2. Parallel feature branches modified shared root files (`bun.lock`, root `tsconfig.json`), causing recurring merge conflicts and lockfile drift.
  3. UI components were authored in isolation without being mounted into active Studio/app routes, leaving features unreachable by users.
- **Impact**: Broken deployments on fresh databases, stalled PR queues due to lockfile/config conflicts, and dead UI code.
- **Permanent Mitigation**:
  - Require versioned SQL migrations in `core/database/migrations/*.sql`.
  - Keep parallel feature implementations isolated inside dedicated feature directories and avoid uncoordinated edits to `bun.lock` and root `tsconfig.json`.
  - Require Layer 4 verification proving interactive Batch CRUD UI components are mounted, rendered, and exercised by tests.
- **Regression Control**: Enforced via `docs/engineering/verification.md`, `CONTRIBUTING.md`, and `.github/pull_request_template.md` checklist.

---

## INC-005: Non-Cryptographic Placeholder Hashes (FNV-1a / MD5) & Hardcoded Secrets

- **Status**: Remediated & blocked by CI
- **Location**: Prototype checksum, signing, and token helpers
- **Root Cause**: Prototype code used non-cryptographic FNV-1a (`2166136261` / `16777619`) or broken MD5 (`createHash('md5')`) hashes alongside hardcoded fallback signing secrets instead of real cryptographic primitives and validated environment configuration.
- **Impact**: Forged signatures, trivial hash collisions, and compromised confidentiality/integrity in production environments.
- **Permanent Mitigation**:
  - Standardized exclusively on `node:crypto` (`HMAC-SHA256`, `AES-256-GCM`, `Ed25519`, `SHA-256`) with strict startup validation that required secret environment variables are present and high-entropy.
  - Added `FORBIDDEN_WEAK_HASH` static diff check to `scripts/ci/verify-pr-evidence.mjs` rejecting FNV-1a constants and MD5 usage in added source lines.
- **Regression Control**: `scripts/ci/verify-pr-evidence.mjs` diff gate + negative-case unit tests verifying missing/invalid secrets fail closed.
