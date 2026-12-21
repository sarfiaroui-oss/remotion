import {z} from 'zod';

export const R09F37_FEATURE_ID = 'R09-F37';
export const R09F37_EVENT_TYPE =
	'com.atelier.r09.cross_org_federated_sharing_data_marketplace.v1';

export const FederationLinkStatusSchema = z.enum([
	'ACTIVE',
	'DEGRADED',
	'REVOKED',
]);
export type FederationLinkStatus = z.infer<typeof FederationLinkStatusSchema>;

export const FORBIDDEN_FEDERATION_SCOPES = [
	'*',
	'root',
	'admin:all',
	'billing:write',
	'tenant:impersonate',
] as const;

export const CreateFederationLinkSchema = z.object({
	partnerOrgId: z.string().min(2).max(128),
	partnerEndpointUrl: z.string().url(),
	requestedCapabilities: z.array(z.string().min(1).max(120)).min(1).max(32),
	datasetSlug: z.string().min(2).max(128),
	negotiationLatencyMs: z.number().nonnegative().max(10000).default(18),
	leaseTtlSeconds: z.number().int().min(60).max(86400).default(3600),
	simulatePeerOutage: z.boolean().default(false),
});
export type CreateFederationLinkInput = z.infer<
	typeof CreateFederationLinkSchema
>;

export const UpdateFederationLinkSchema = z.object({
	expectedVersion: z.number().int().min(1),
	requestedCapabilities: z
		.array(z.string().min(1).max(120))
		.min(1)
		.max(32)
		.optional(),
	negotiationLatencyMs: z.number().nonnegative().max(10000).optional(),
	leaseTtlSeconds: z.number().int().min(60).max(86400).optional(),
	status: FederationLinkStatusSchema.optional(),
});
export type UpdateFederationLinkInput = z.infer<
	typeof UpdateFederationLinkSchema
>;

export type FederationFallbackMode = 'LOCAL_CACHED_CATALOG' | null;

export type FederationLinkPayload = {
	partnerOrgId: string;
	partnerEndpointUrl: string;
	requestedCapabilities: string[];
	datasetSlug: string;
	negotiationLatencyMs: number;
	slaMet: boolean;
	leaseTtlSeconds: number;
	contractDigest: string;
	leaseSignature: string;
	degraded: boolean;
	fallbackMode: FederationFallbackMode;
};
