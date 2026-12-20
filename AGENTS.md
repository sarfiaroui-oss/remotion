## Setup commands

```bash
# Install dependencies (uses Bun)
bun install

# Build all packages
bunx turbo run make

# Run tests and linting
bunx turbo run lint test

# Clean build artifacts
bun run clean

# Build a specific package
bunx turbo run make --filter='<package-name>'
```

Use `bunx` (not `npx`) to run package binaries.

The current Remotion version can be found in `packages/core/src/version.ts`. The next version should increment the patch version by 1.

## Coding style

- Keep things in one function unless they are composable or reusable.
- Do not extract single-use helpers preemptively. Inline the logic at the call site unless the helper is reused, hides a genuinely complex boundary, or has a clear independent name that improves the caller.

## Internal API optionality

When adding or reviewing TypeScript parameters, React props, or type/interface members, make new internal inputs preferably nullable (`T | null`), not optional (`?:`). Public exported APIs are exempt when requiring the input would be breaking.

## Pull requests

Use the `$pr` skill to create or update pull requests.

## Key services

- **Remotion Studio** (dev testbed): `cd packages/example && bun run dev` — starts at `http://localhost:3000`. This is the main dev UI for previewing video compositions.
- **Player testbed**: `cd packages/player-example && bun run dev` — for testing `@remotion/player` changes.
- **Docs site**: `cd packages/docs && bun run start` — Docusaurus dev server.

## Rendering test videos

From `packages/example`:

- `bunx remotion compositions` — list available compositions.
- `bunx remotion render <comp-id> --output ../../out/video.mp4` — render a video.
- `bunx remotion still <comp-id> --output ../../out/still.png` — render a still image.

## Production Engineering Standards & Verification Gate (R09 Commercial Roadmap)

All feature PRs for `sarfiaroui-oss/remotion` (Master Trackers `#1` and `#2`) must adhere to the 4-layer 100% production standard documented in `docs/engineering/verification.md`, `docs/engineering/incidents.md`, and `docs/engineering/controls.md`:

1. **Master Tracker Safety:** NEVER write `Closes #1`, `Fixes #1`, `Closes #2`, or `Fixes #2` in commits or PR descriptions. Always reference `Part of #1 (<FEATURE_IDs>)` or `Part of #2 (<FEATURE_IDs>)`.
2. **Layer 1 — Real SQL Persistence:** Every feature must have normalized SQL schema tables in `core/database/migrations/` (`CREATE TABLE IF NOT EXISTS ...`) and live SQLite/SQL repository classes. Volatile in-memory `Map`/array runtime adapters are forbidden in production API routes.
3. **Layer 2 — Real Cryptography & Enterprise Resilience:** Use real `node:crypto` primitives only (`SHA-256`, `HMAC-SHA256`, `AES-256-GCM`, `Ed25519`, `timingSafeEqual`). FNV-1a, MD5, and hardcoded signing secrets are strictly forbidden. Enforce per-tenant isolation, per-tenant sliding-window circuit breakers, per-tenant adaptive token-bucket rate limiters (`429`), `Idempotency-Key` coalescing, optimistic locking (`409`), immutable usage ledgers (`DELETE` soft-deletes only, never refunds budgets), and non-resurrection of soft-deleted entities.
4. **Layer 3 — Fail-Closed Server-Side Auth & Dedicated Routes:** Authenticate every API route through `core/auth/remotion_auth_guard.ts` (SHA-256 DB API key lookup or HMAC-SHA256 signed session verified against `REMOTION_AUTH_SIGNING_SECRET`). Never trust spoofable raw identity/role headers (`x-tenant-id`, `x-actor-id`, `x-actor-roles`, `x-actor-permissions`). Every feature requires its own dedicated Zod-validated REST route plus exact roadmap slug alias route, returning `Cache-Control: no-store`.
5. **Layer 4 — Mounted Interactive UI & Positive/Negative Proof:** Mount an interactive CRUD UI page in the application router wired via authenticated `fetch()`, and run automated positive and negative tests producing a JSON test report validated by `scripts/ci/verify-pr-evidence.mjs`.
