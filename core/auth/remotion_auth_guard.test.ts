import {Database} from 'bun:sqlite';
import {describe, expect, test} from 'bun:test';
import {
	authenticateAndAuthorizeRequest,
	createNoStoreJsonResponse,
	createSqliteApiKeyStore,
	getValidatedSigningSecret,
	seedSqliteApiKey,
	signSessionToken,
} from './remotion_auth_guard';

const TEST_SECRET = 'remotion-test-signing-secret-32-chars-minimum-ok';

function setupAuth() {
	const db = new Database(':memory:');
	const apiKeyStore = createSqliteApiKeyStore(db);
	seedSqliteApiKey(db, {
		id: 'key-op-1',
		tenant_id: 'tenant-alpha',
		actor_id: 'actor-op',
		raw_key: 'rm_live_alpha_operator_key_12345',
		roles: ['render:operator'],
		revoked_at: null,
		expires_at: null,
	});
	seedSqliteApiKey(db, {
		id: 'key-reader-1',
		tenant_id: 'tenant-alpha',
		actor_id: 'actor-reader',
		raw_key: 'rm_live_alpha_reader_key_12345',
		roles: ['render:reader'],
		revoked_at: null,
		expires_at: null,
	});
	seedSqliteApiKey(db, {
		id: 'key-empty-roles',
		tenant_id: 'tenant-alpha',
		actor_id: 'actor-empty',
		raw_key: 'rm_live_alpha_empty_key_12345',
		roles: [],
		revoked_at: null,
		expires_at: null,
	});
	seedSqliteApiKey(db, {
		id: 'key-revoked',
		tenant_id: 'tenant-alpha',
		actor_id: 'actor-revoked',
		raw_key: 'rm_live_alpha_revoked_key_12345',
		roles: ['admin'],
		revoked_at: '2026-01-01T00:00:00.000Z',
		expires_at: null,
	});
	return {
		db,
		config: {
			apiKeyStore,
			signingSecret: TEST_SECRET,
			nowMs: () => 1_800_000_000_000,
		},
	};
}

describe('remotion_auth_guard fail-closed server-side auth', () => {
	test('authenticates valid database SHA-256 API key and enforces role', () => {
		const {db, config} = setupAuth();
		const req = new Request('https://remotion.local/api/v2/test', {
			headers: {
				Authorization: 'Bearer rm_live_alpha_operator_key_12345',
			},
		});
		const res = authenticateAndAuthorizeRequest(req, config, {
			requiredRoles: ['render:operator'],
			expectedTenantId: 'tenant-alpha',
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.principal.tenant_id).toBe('tenant-alpha');
			expect(res.principal.actor_id).toBe('actor-op');
			expect(res.principal.auth_method).toBe('api_key');
		}
		db.close();
	});

	test('authenticates HMAC-SHA256 signed session cookie', () => {
		const {db, config} = setupAuth();
		const token = signSessionToken(
			{
				tenant_id: 'tenant-beta',
				actor_id: 'actor-beta',
				roles: ['render:writer'],
				exp_ms: 1_800_000_060_000,
			},
			TEST_SECRET,
		);
		const req = new Request('https://remotion.local/api/v2/test', {
			headers: {Cookie: `remotion_session=${token}`},
		});
		const res = authenticateAndAuthorizeRequest(req, config, {
			requiredRoles: ['render:writer'],
			expectedTenantId: 'tenant-beta',
		});
		expect(res.ok).toBe(true);
		if (res.ok) {
			expect(res.principal.auth_method).toBe('signed_session');
			expect(res.principal.tenant_id).toBe('tenant-beta');
		}
		db.close();
	});

	test('returns 401 UNAUTHENTICATED when only spoofed identity headers are sent', () => {
		const {db, config} = setupAuth();
		const req = new Request('https://remotion.local/api/v2/test', {
			headers: {
				'x-tenant-id': 'tenant-alpha',
				'x-actor-id': 'actor-admin',
				'x-actor-roles': 'admin',
				'x-actor-permissions': 'render:*',
			},
		});
		const res = authenticateAndAuthorizeRequest(req, config, {
			requiredRoles: ['render:reader'],
			expectedTenantId: null,
		});
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.status).toBe(401);
			expect(res.code).toBe('UNAUTHENTICATED');
		}
		db.close();
	});

	test('returns 401 UNAUTHENTICATED for revoked API key or tampered/expired session', () => {
		const {db, config} = setupAuth();
		const revokedReq = new Request('https://remotion.local/api/v2/test', {
			headers: {'x-api-key': 'rm_live_alpha_revoked_key_12345'},
		});
		const r1 = authenticateAndAuthorizeRequest(revokedReq, config, {
			requiredRoles: ['admin'],
			expectedTenantId: null,
		});
		expect(r1.ok).toBe(false);
		if (!r1.ok) expect(r1.status).toBe(401);

		const expiredTok = signSessionToken(
			{
				tenant_id: 'tenant-alpha',
				actor_id: 'actor-1',
				roles: ['admin'],
				exp_ms: 1_799_999_000_000,
			},
			TEST_SECRET,
		);
		const expiredReq = new Request('https://remotion.local/api/v2/test', {
			headers: {Authorization: `Bearer ${expiredTok}`},
		});
		const r2 = authenticateAndAuthorizeRequest(expiredReq, config, {
			requiredRoles: ['admin'],
			expectedTenantId: null,
		});
		expect(r2.ok).toBe(false);
		if (!r2.ok) expect(r2.status).toBe(401);

		const tamperedReq = new Request('https://remotion.local/api/v2/test', {
			headers: {Authorization: `Bearer ${expiredTok}tampered`},
		});
		const r3 = authenticateAndAuthorizeRequest(tamperedReq, config, {
			requiredRoles: ['admin'],
			expectedTenantId: null,
		});
		expect(r3.ok).toBe(false);
		if (!r3.ok) expect(r3.status).toBe(401);
		db.close();
	});

	test('returns 403 TENANT_MISMATCH on cross-tenant access', () => {
		const {db, config} = setupAuth();
		const req = new Request('https://remotion.local/api/v2/test', {
			headers: {Authorization: 'Bearer rm_live_alpha_operator_key_12345'},
		});
		const res = authenticateAndAuthorizeRequest(req, config, {
			requiredRoles: ['render:operator'],
			expectedTenantId: 'tenant-other',
		});
		expect(res.ok).toBe(false);
		if (!res.ok) {
			expect(res.status).toBe(403);
			expect(res.code).toBe('TENANT_MISMATCH');
		}
		db.close();
	});

	test('returns 403 FORBIDDEN_ROLE on empty roles or insufficient role', () => {
		const {db, config} = setupAuth();
		const emptyReq = new Request('https://remotion.local/api/v2/test', {
			headers: {Authorization: 'Bearer rm_live_alpha_empty_key_12345'},
		});
		const r1 = authenticateAndAuthorizeRequest(emptyReq, config, {
			requiredRoles: ['render:reader'],
			expectedTenantId: null,
		});
		expect(r1.ok).toBe(false);
		if (!r1.ok) {
			expect(r1.status).toBe(403);
			expect(r1.code).toBe('FORBIDDEN_ROLE');
		}

		const readerReq = new Request('https://remotion.local/api/v2/test', {
			headers: {Authorization: 'Bearer rm_live_alpha_reader_key_12345'},
		});
		const r2 = authenticateAndAuthorizeRequest(readerReq, config, {
			requiredRoles: ['render:operator'],
			expectedTenantId: null,
		});
		expect(r2.ok).toBe(false);
		if (!r2.ok) {
			expect(r2.status).toBe(403);
			expect(r2.code).toBe('FORBIDDEN_ROLE');
		}
		db.close();
	});

	test('sets Cache-Control: no-store on JSON responses and validates signing secret length', () => {
		const resp = createNoStoreJsonResponse(200, {ok: true});
		expect(resp.headers.get('cache-control')).toBe('no-store');
		expect(() =>
			getValidatedSigningSecret({REMOTION_AUTH_SIGNING_SECRET: 'short'}),
		).toThrow();
		expect(
			getValidatedSigningSecret({
				REMOTION_AUTH_SIGNING_SECRET: TEST_SECRET,
			}),
		).toBe(TEST_SECRET);
	});
});
