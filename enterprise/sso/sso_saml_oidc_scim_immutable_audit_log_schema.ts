import {z} from 'zod';

export const R09F27_EVENT_TYPE =
	'com.atelier.r09.sso_saml_oidc_scim_immutable_audit_log.v1' as const;

export const ScimGroupMappingSchema = z.object({
	scimGroupId: z.string().min(1).max(80),
	rebacRole: z.enum([
		'admin',
		'render:operator',
		'render:writer',
		'render:reader',
	]),
	memberIds: z.array(z.string().min(1).max(80)).min(1).max(100),
});

export const CreateSsoScimSyncInputSchema = z.object({
	protocol: z.enum(['SAML2', 'OIDC']),
	idpIssuerUrl: z.string().url(),
	scimGroups: z.array(ScimGroupMappingSchema).min(1).max(50),
	simulateIdpOutage: z.boolean().optional(),
});

export const UpdateSsoScimSyncInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z.enum(['SYNCED', 'PAUSED', 'REVOKED']).optional(),
});

export type SsoScimSyncPayload = {
	protocol: 'SAML2' | 'OIDC';
	idpIssuerUrl: string;
	mappedRebacTuples: string[];
	tupleCount: number;
	syncReceiptHmacSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	syncedAt: string;
};
