# Operating the shared Remotion draft service

This Bun service owns composition drafts on 80 registered features. Each primary route and alias appends `/drafts` and addresses the same tenant and feature. These paths leave the domain API to each feature PR. Compile produces a signed local artifact, a run and one draft compilation unit. It never submits a cloud render, contacts a payment service or executes user code. Track those integrations in #86.

## First start

Use Bun 1.4.3. Install with `bun install --frozen-lockfile --ignore-scripts`. Provide an absolute REMOTION_DB_PATH on a private persistent volume, REMOTION_PUBLIC_ORIGIN set to the canonical HTTPS origin without a trailing slash, and a random REMOTION_AUTH_SIGNING_SECRET of at least 32 characters from a secret manager. PORT defaults to 3001. The server listens on 127.0.0.1. For local development a loopback origin such as http://127.0.0.1:3001 is supported.

With the service stopped, issue a short-lived operator key from a trusted shell. Set REMOTION_BOOTSTRAP_API_KEY to a separate random key, TENANT_ID to the authorized workspace and ACTOR_ID to the operator identity. Disable shell tracing. This example grants editing and compilation for one day. Provision separate read-only and administrator identities as needed.

```bash
umask 077
bun -e '
import {randomUUID} from "node:crypto"
import {R09UnifiedDatabase} from "./core/database/r09_unified_store"
import {seedSqliteApiKey} from "./core/auth/remotion_auth_guard"
const {REMOTION_DB_PATH:path, REMOTION_BOOTSTRAP_API_KEY:key, TENANT_ID:tenant, ACTOR_ID:actor}=process.env
if (!path || path===":memory:" || !tenant || !actor || !key || key.length<32) throw Error("Incomplete bootstrap settings")
const db = new R09UnifiedDatabase(path)
try {
  seedSqliteApiKey(db.db, {id:randomUUID(), tenant_id:tenant, actor_id:actor, raw_key:key, roles:["render:writer","render:operator"], revoked_at:null, expires_at:new Date(Date.now()+86400000).toISOString()})
} finally { db.close() }
'
unset REMOTION_BOOTSTRAP_API_KEY
bun core/platform/server.ts
```

Open `/studio/r09` and supply the key. Serve the UI and API through the same TLS reverse proxy. Preserve Origin, conditional and idempotency headers. Disable response buffering for event streams. Redact cookies, request payloads, API keys and Authorization from logs. Use a dedicated process account and one local SQLite volume. Do not run independently writable copies behind a load balancer.

## Client contract

- Authenticate with exactly one API key or valid signed session. Read the authenticated `/api/v2/session/bootstrap`, `/api/v2/remotion/health` and `/api/v2/remotion/openapi.json` endpoints. Verify a tenant-scoped health response and the expected 80 registrations before enabling traffic.
- Use a fresh Idempotency-Key per mutation. Retry the same body, version and key after a transport failure. Supply the quoted version in If-Match for edits, deletes and compilation. On version conflict fetch the current draft and reconcile before issuing a new mutation. Respect Retry-After on throttling and busy responses.
- Use JSON with title, width, height and fps. Requests are limited to 16 KiB. Lists show up to 100 active rows. Verify compiled artifacts before delivery. Keep the signing secret stable across restarts. Replacing it invalidates sessions and verification with the old key. Preserve the previous key securely during a rollback.
- Resume the event stream using Last-Event-ID. Clients must reconnect after the bounded connection closes. Only administrators may inspect the audit log and verify its chain. Deletion hides drafts and related runs. Soft deletion and retained receipts require a separate retention and erasure policy.

## Migration and recovery

Before deployment drain writes, stop the service and create a consistent encrypted SQLite backup using the online backup API or the SQLite shell backup command. Test restoration to another volume. Never copy a live database without its write-ahead log. Keep the previous application and its secret version alongside the backup.

On startup the database applies the versioned SQL migrations, including `20261221000000_foundation.sql`. For a bundled deployment place the full migrations directory beside server.js. Run `bun core/platform/server.ts --check` on a clean temporary database. On a restored copy check SQLite integrity, foreign keys, replay, tenant isolation and audit verification before switching traffic. If the rollout fails, stop writes, preserve the failing volume, restore the pre-deployment snapshot and run the previous application with its matching credentials. Reconcile writes since the backup before reopening access.

## Worker and adapter boundaries

Set `REMOTION_RENDERER_LOOPBACK_ONLY=1` on a local rendering worker to bind its static server exclusively to 127.0.0.1 without enumerating host network interfaces. Use this when the browser runs in the same network namespace as the worker. The default interface selection is unchanged.

Run background work under `withFeatureTenant(tenantId, operation)` using the trusted principal or the tenant on a verified job. The HTTP handler installs this scope after authentication. The first fourteen database batches retain their older raw lookup call shape, but reject calls with no tenant. Explicit reads must match the active scope. Pass the last observed version to softDelete. A stale version or a zero-row write returns a conflict and requires a fresh read. Never treat a deleted row as a new idempotent creation.
