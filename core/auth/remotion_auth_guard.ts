import type {Database} from 'bun:sqlite';
import {createHash, createHmac, randomUUID, timingSafeEqual} from 'node:crypto';

export type RemotionRole =
	| 'admin'
	| 'render:operator'
	| 'render:writer'
	| 'render:reader';

export interface AuthenticatedPrincipal {
	readonly tenant_id: string;
	readonly actor_id: string;
	readonly roles: readonly RemotionRole[];
	readonly auth_method: 'api_key' | 'signed_session';
	readonly key_id: string | null;
	readonly correlation_id: string;
}

export interface ApiKeyLookupRecord {
	readonly id: string;
	readonly tenant_id: string;
	readonly actor_id: string;
	readonly lookup_hash: string;
	readonly roles_json: string;
	readonly revoked_at: string | null;
	readonly expires_at: string | null;
}

export interface ApiKeyStore {
	findByLookupHash(lookupHash: string): ApiKeyLookupRecord | null;
}

export interface AuthGuardConfig {
	readonly apiKeyStore: ApiKeyStore;
	readonly signingSecret: string;
	readonly nowMs: (() => number) | null;
}

export type AuthGuardResult =
	| {readonly ok: true; readonly principal: AuthenticatedPrincipal}
	| {
			readonly ok: false;
			readonly status: 401 | 403;
			readonly code:
				| 'UNAUTHENTICATED'
				| 'TENANT_MISMATCH'
				| 'TENANT_HEADER_MISMATCH'
				| 'FORBIDDEN_ROLE';
			readonly message: string;
			readonly correlation_id: string;
	  };

const VALID_ROLES = new Set<RemotionRole>([
	'admin',
	'render:operator',
	'render:writer',
	'render:reader',
]);

export function hashApiKeyLookup(rawApiKey: string): string {
	return createHash('sha256').update(rawApiKey, 'utf8').digest('hex');
}

export function getValidatedSigningSecret(
	envSource: Record<string, string | undefined> | null = null,
): string {
	const src = envSource ?? process.env;
	const secret = (src.REMOTION_AUTH_SIGNING_SECRET ?? '').trim();
	if (secret.length < 32) {
		throw new Error(
			'REMOTION_AUTH_SIGNING_SECRET must be set and at least 32 characters long',
		);
	}
	return secret;
}

export function createSqliteApiKeyStore(db: Database): ApiKeyStore {
	db.run(`
		CREATE TABLE IF NOT EXISTS remotion_api_keys (
			id TEXT PRIMARY KEY,
			tenant_id TEXT NOT NULL,
			actor_id TEXT NOT NULL,
			lookup_hash TEXT NOT NULL UNIQUE,
			roles_json TEXT NOT NULL,
			revoked_at TEXT,
			expires_at TEXT,
			created_at TEXT NOT NULL
		)
	`);
	db.run(
		'CREATE INDEX IF NOT EXISTS idx_remotion_api_keys_tenant ON remotion_api_keys (tenant_id)',
	);

	const stmt = db.query<ApiKeyLookupRecord, [string]>(
		`SELECT id, tenant_id, actor_id, lookup_hash, roles_json, revoked_at, expires_at
		 FROM remotion_api_keys
		 WHERE lookup_hash = ?1`,
	);

	return {
		findByLookupHash(lookupHash: string): ApiKeyLookupRecord | null {
			return stmt.get(lookupHash) ?? null;
		},
	};
}

export function seedSqliteApiKey(
	db: Database,
	params: {
		id: string;
		tenant_id: string;
		actor_id: string;
		raw_key: string;
		roles: readonly RemotionRole[];
		revoked_at: string | null;
		expires_at: string | null;
	},
): string {
	const lookupHash = hashApiKeyLookup(params.raw_key);
	db.query(
		`INSERT INTO remotion_api_keys
		 (id, tenant_id, actor_id, lookup_hash, roles_json, revoked_at, expires_at, created_at)
		 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
	).run(
		params.id,
		params.tenant_id,
		params.actor_id,
		lookupHash,
		JSON.stringify(params.roles),
		params.revoked_at,
		params.expires_at,
		new Date().toISOString(),
	);
	return lookupHash;
}

export function signSessionToken(
	payload: {
		tenant_id: string;
		actor_id: string;
		roles: readonly RemotionRole[];
		exp_ms: number;
	},
	signingSecret: string,
): string {
	if (signingSecret.trim().length < 32) {
		throw new Error('Signing secret must be at least 32 characters long');
	}
	const bodyB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString(
		'base64url',
	);
	const sig = createHmac('sha256', signingSecret)
		.update(bodyB64, 'utf8')
		.digest('base64url');
	return `rsess.${bodyB64}.${sig}`;
}

function verifySignedSessionToken(
	token: string,
	signingSecret: string,
	nowMs: number,
): {
	tenant_id: string;
	actor_id: string;
	roles: readonly RemotionRole[];
} | null {
	if (signingSecret.trim().length < 32 || token.length > 8192) return null;
	const parts = token.split('.');
	if (parts.length !== 3 || parts[0] !== 'rsess') {
		return null;
	}
	const bodyB64 = parts[1] ?? '';
	const providedSig = parts[2] ?? '';
	const expectedSig = createHmac('sha256', signingSecret)
		.update(bodyB64, 'utf8')
		.digest('base64url');

	const providedBuf = Buffer.from(providedSig, 'utf8');
	const expectedBuf = Buffer.from(expectedSig, 'utf8');
	if (
		providedBuf.length !== expectedBuf.length ||
		!timingSafeEqual(new Uint8Array(providedBuf), new Uint8Array(expectedBuf))
	) {
		return null;
	}

	try {
		const decoded = JSON.parse(
			Buffer.from(bodyB64, 'base64url').toString('utf8'),
		) as Record<string, unknown>;
		if (
			typeof decoded.tenant_id !== 'string' ||
			decoded.tenant_id.trim().length === 0 ||
			typeof decoded.actor_id !== 'string' ||
			decoded.actor_id.trim().length === 0 ||
			typeof decoded.exp_ms !== 'number' ||
			!Number.isSafeInteger(decoded.exp_ms) ||
			decoded.exp_ms <= nowMs ||
			!Array.isArray(decoded.roles)
		) {
			return null;
		}
		const roles = decoded.roles.filter(
			(r): r is RemotionRole =>
				typeof r === 'string' && VALID_ROLES.has(r as RemotionRole),
		);
		return {
			tenant_id: decoded.tenant_id.trim(),
			actor_id: decoded.actor_id.trim(),
			roles,
		};
	} catch {
		return null;
	}
}

function extractSessionCookie(cookieHeader: string | null): string | null {
	if (cookieHeader === null || cookieHeader.trim().length === 0) {
		return null;
	}
	for (const part of cookieHeader.split(';')) {
		const [k, ...rest] = part.trim().split('=');
		if (k === 'remotion_session') {
			const val = rest.join('=').trim();
			return val.length > 0 ? val : null;
		}
	}
	return null;
}

export function createNoStoreJsonResponse(
	status: number,
	body: unknown,
	extraHeaders: Record<string, string> | null = null,
): Response {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
		Pragma: 'no-cache',
	};
	if (extraHeaders !== null) {
		for (const [k, v] of Object.entries(extraHeaders)) {
			headers[k] = v;
		}
	}
	return new Response(JSON.stringify(body), {status, headers});
}

export function authenticateAndAuthorizeRequest(
	request: Request,
	config: AuthGuardConfig,
	options: {
		requiredRoles: readonly RemotionRole[];
		expectedTenantId: string | null;
	},
): AuthGuardResult {
	const correlationId =
		request.headers.get('x-correlation-id')?.trim() || randomUUID();
	const now = config.nowMs !== null ? config.nowMs() : Date.now();

	const authHeader = request.headers.get('authorization')?.trim() ?? '';
	const apiKeyHeader = request.headers.get('x-api-key')?.trim() ?? '';
	const cookieToken = extractSessionCookie(request.headers.get('cookie'));

	if (
		!Number.isSafeInteger(now) ||
		[authHeader, apiKeyHeader, cookieToken].filter(Boolean).length !== 1 ||
		(authHeader && !/^Bearer [^\s]+$/i.test(authHeader)) ||
		apiKeyHeader.length > 4096
	) {
		return {
			ok: false,
			status: 401,
			code: 'UNAUTHENTICATED',
			message: 'Provide one valid credential',
			correlation_id: correlationId,
		};
	}
	let bearerToken: string | null = null;
	if (authHeader.toLowerCase().startsWith('bearer ')) {
		bearerToken = authHeader.slice(7).trim();
	}

	let principal: AuthenticatedPrincipal | null = null;

	// 1. Check signed session token (Bearer rsess.* or cookie remotion_session)
	const sessionCandidate =
		bearerToken !== null && bearerToken.startsWith('rsess.')
			? bearerToken
			: cookieToken;

	if (sessionCandidate !== null) {
		const verified = verifySignedSessionToken(
			sessionCandidate,
			config.signingSecret,
			now,
		);
		if (verified !== null) {
			principal = {
				tenant_id: verified.tenant_id,
				actor_id: verified.actor_id,
				roles: verified.roles,
				auth_method: 'signed_session',
				key_id: null,
				correlation_id: correlationId,
			};
		}
	}

	// 2. Check database-backed SHA-256 API key (Bearer <key> or X-Api-Key)
	if (principal === null) {
		const rawKey =
			bearerToken !== null && !bearerToken.startsWith('rsess.')
				? bearerToken
				: apiKeyHeader.length > 0
					? apiKeyHeader
					: null;

		if (rawKey !== null && rawKey.length > 0) {
			const lookupHash = hashApiKeyLookup(rawKey);
			const record = config.apiKeyStore.findByLookupHash(lookupHash);
			if (
				record !== null &&
				record.revoked_at === null &&
				record.actor_id.trim() &&
				record.tenant_id.trim() &&
				record.lookup_hash === lookupHash
			) {
				const notExpired =
					record.expires_at === null || Date.parse(record.expires_at) > now;
				if (notExpired) {
					let parsedRoles: RemotionRole[] = [];
					try {
						const raw = JSON.parse(record.roles_json);
						if (Array.isArray(raw)) {
							parsedRoles = raw.filter(
								(r): r is RemotionRole =>
									typeof r === 'string' && VALID_ROLES.has(r as RemotionRole),
							);
						}
					} catch {
						parsedRoles = [];
					}

					principal = {
						tenant_id: record.tenant_id,
						actor_id: record.actor_id,
						roles: parsedRoles,
						auth_method: 'api_key',
						key_id: record.id,
						correlation_id: correlationId,
					};
				}
			}
		}
	}

	// Fail closed on missing, invalid, or spoofed-only identity headers
	if (principal === null) {
		return {
			ok: false,
			status: 401,
			code: 'UNAUTHENTICATED',
			message:
				'Valid API key or signed session credential is required; raw identity headers are not trusted',
			correlation_id: correlationId,
		};
	}

	// Reject explicit tenant mismatch against resource/path tenant
	if (
		options.expectedTenantId !== null &&
		options.expectedTenantId !== principal.tenant_id
	) {
		return {
			ok: false,
			status: 403,
			code: 'TENANT_MISMATCH',
			message: 'Authenticated principal does not belong to target tenant',
			correlation_id: correlationId,
		};
	}

	// Fail closed on empty roles or insufficient role
	if (principal.roles.length === 0) {
		return {
			ok: false,
			status: 403,
			code: 'FORBIDDEN_ROLE',
			message: 'Principal has no assigned roles',
			correlation_id: correlationId,
		};
	}

	const hasRequiredRole =
		principal.roles.includes('admin') ||
		options.requiredRoles.some((reqRole) => principal.roles.includes(reqRole));

	if (!hasRequiredRole) {
		return {
			ok: false,
			status: 403,
			code: 'FORBIDDEN_ROLE',
			message: `Insufficient role; requires one of: ${options.requiredRoles.join(', ')}`,
			correlation_id: correlationId,
		};
	}

	return {ok: true, principal};
}
