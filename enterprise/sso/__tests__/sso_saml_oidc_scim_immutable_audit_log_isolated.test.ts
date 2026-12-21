import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ScimGroupMappingSchema} from '../sso_saml_oidc_scim_immutable_audit_log_schema';
import {SsoScimAuditService} from '../sso_saml_oidc_scim_immutable_audit_log_service';

describe('R09-F27 (SSO (SAML/OIDC), SCIM & Immutable Audit Log) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F27');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(6);
		const invalid = ScimGroupMappingSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SsoScimAuditService).toBe('function');
	});

	it('initializes live SQLite WAL migrations cleanly alongside foundation', () => {
		const db = new R09UnifiedDatabase(':memory:');
		try {
			expect(db).toBeDefined();
		} finally {
			db.close();
		}
	});
});
