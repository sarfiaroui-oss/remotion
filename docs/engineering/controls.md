# Engineering Governance & Security Controls Inventory

This document catalogs every automated in-repo CI gate, runtime security boundary, ownership rule, and host-side GitHub governance script active in `sarfiaroui-oss/remotion`.

## 1. In-Repo CI Gates & Verification Scripts

| Control | Path | Trigger / Enforcement | What It Blocks or Verifies |
| --- | --- | --- | --- |
| **Remotion Verification Gate** | `.github/workflows/remotion-verification-gate.yml` | `pull_request` (`opened`, `edited`, `synchronize`, `reopened`, `ready_for_review`), `push` (`main`), `workflow_dispatch` | Runs two chained jobs: `Remotion Policy` (PR body + diff scan) and `Remotion Verification Gate` (frozen Bun install, `oxfmt --check`, JSON test execution, and test report verification). Pinned action SHAs, `step-security/harden-runner`, read-only token permissions. |
| **PR Evidence & Diff Validator** | `scripts/ci/verify-pr-evidence.mjs` | Invoked by `Remotion Policy` and `Remotion Verification Gate` (and locally) | Validates: (1) all 5 required PR template sections (`## Summary`, `## Acceptance Evidence`, `## Negative-Case / Before-Fix Proof`, `## Exact Commands & Results`, `## Verification Checklist`), (2) zero unchecked checklist items, (3) non-trivial negative-case proof (`>= 20` chars), (4) zero master-tracker auto-close keywords targeting `#1` or `#2`, (5) diff rules blocking `.skip`/`.only`, `continue-on-error: true`, `TODO`/`FIXME`, spoofable identity/role headers, and FNV-1a/MD5 hashes, and (6) test report integrity (`total > 0`, `failed === 0`, `skipped === 0`, `passed === total`). |
| **Structured JSON Test Runner** | `scripts/ci/run-tests-json.mjs` | Invoked by `Remotion Verification Gate` and locally | Executes Bun test suites and writes a machine-readable JSON report (`total`, `passed`, `failed`, `skipped`) consumed by `verify-pr-evidence.mjs --test-report`. |
| **Validator Unit Tests** | `scripts/ci/verify-pr-evidence.test.ts` | Executed inside `Remotion Verification Gate` | Regression-tests positive and negative cases for PR body validation, diff scanning, and test report enforcement. |

## 2. Runtime Security & Ownership Controls

| Control | Path | Scope | Purpose |
| --- | --- | --- | --- |
| **Centralized Auth Guard** | `core/auth/remotion_auth_guard.ts` | All authenticated backend/API routes | Fail-closed server-side verification of caller identity, tenant boundary, roles, and permissions. Eliminates reliance on client-spoofable HTTP headers (see `INC-002`). |
| **Auth Guard Test Suite** | `core/auth/remotion_auth_guard.test.ts` | Executed in `Remotion Verification Gate` | Proves unauthenticated, malformed, expired, cross-tenant, and spoofed-header requests fail closed. |
| **Code Ownership Rules** | `CODEOWNERS` | `.github/workflows/`, `scripts/ci/`, `ci/`, `docs/engineering/`, `core/auth/`, `AGENTS.md`, `CONTRIBUTING.md` | Ensures security-critical workflows, CI gates, auth guards, and governance documentation require explicit owner review before merge. |
| **PR Template** | `.github/pull_request_template.md` | All new pull requests | Pre-populates the exact sections, tracker safety reminder (`Part of #1` / `Part of #2`), and 8-item verification checklist checked by `verify-pr-evidence.mjs`. |

## 3. Host-Side GitHub Governance Scripts

Host-side scripts live under `ci/` and are executed by a repository administrator with `gh` CLI authentication (`repo` / `admin:org` / ruleset write scope):

| Script / Config | Path | Purpose & Usage |
| --- | --- | --- |
| **Main Branch Ruleset Spec** | `ci/main-rules.json` | Declarative GitHub Ruleset targeting `refs/heads/main`. Requires status check `Remotion Verification Gate`, pull request review (with code owner review), blocks force pushes (`non_fast_forward`), and blocks branch deletion. |
| **Branch Protection Installer** | `ci/protect-main.sh` | Idempotent `gh api` script that creates or updates the `main` branch ruleset on `sarfiaroui-oss/remotion` using `ci/main-rules.json`. Run via: `bash ci/protect-main.sh` |
| **Standing Governance Guide Body** | `ci/standing-guide-issue.md` | Authoritative pinned/standing GitHub issue body summarizing engineering governance, 4-layer standards, CI gates, and tracker safety rules for contributors and agents. |
| **Standing Guide Installer** | `ci/install-standing-guide.sh` | Idempotent `gh issue` script that checks for an existing standing governance issue by title and either updates it in place or creates it in `sarfiaroui-oss/remotion`. Run via: `bash ci/install-standing-guide.sh` |

## 4. Control Maintenance Rules

1. Never weaken or bypass CI checks (`continue-on-error: true`, removing required checks, or excluding production source paths from `verify-pr-evidence.mjs`).
2. Every newly discovered production or audit incident must be appended to `docs/engineering/incidents.md` with a matching automated test or CI rule listed here.
3. Changes to any file covered by `CODEOWNERS` must include explicit rationale and updated verification output in the PR description.
