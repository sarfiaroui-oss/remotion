import {z} from 'zod';

export const CrmFarmStageSchema = z.object({
	id: z.string().min(1).max(64),
	dependsOn: z.array(z.string().min(1).max(64)).max(16).default([]),
});

export const CrmDeltaFieldSchema = z.object({
	tokenKey: z.string().min(1).max(64),
	overlayLayerId: z.string().min(1).max(64),
	maxChars: z.number().int().min(1).max(240).default(80),
	piiClass: z
		.enum(['none', 'name', 'company', 'email', 'custom'])
		.default('none'),
});

export const CreateCrmPersonalizationFarmInputSchema = z.object({
	campaignName: z.string().min(3).max(128),
	crmSource: z.enum(['r26_crm', 'hubspot', 'salesforce', 'csv_parquet']),
	baseTemplateId: z.string().min(3).max(128),
	baseLayerCacheKey: z.string().min(8).max(128),
	targetBatchSize: z.number().int().min(1).max(1_000_000),
	workerConcurrency: z.number().int().min(1).max(4096).default(256),
	priorityTier: z
		.enum(['standard', 'high', 'burst_priority'])
		.default('standard'),
	r03ThrottleRps: z.number().int().min(10).max(50_000).default(2000),
	ephemeralPiiWipeTtlSeconds: z.number().int().min(15).max(300).default(180),
	r25DeliveryChannel: z
		.enum(['email_embed', 'webhook_callback', 's3_manifest'])
		.default('email_embed'),
	deltaFields: z.array(CrmDeltaFieldSchema).min(1).max(32),
	pipelineStages: z.array(CrmFarmStageSchema).min(1).max(32),
	samplePiiManifestJson: z.string().min(2).max(16_384).optional(),
});

export const UpdateCrmPersonalizationFarmInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z
		.enum(['QUEUED', 'WARMING_CACHE', 'DISPATCHING', 'PAUSED', 'COMPLETED'])
		.optional(),
	workerConcurrency: z.number().int().min(1).max(4096).optional(),
	priorityTier: z.enum(['standard', 'high', 'burst_priority']).optional(),
	r03ThrottleRps: z.number().int().min(10).max(50_000).optional(),
	ephemeralPiiWipeTtlSeconds: z.number().int().min(15).max(300).optional(),
});

export type CreateCrmPersonalizationFarmInput = z.infer<
	typeof CreateCrmPersonalizationFarmInputSchema
>;
export type UpdateCrmPersonalizationFarmInput = z.infer<
	typeof UpdateCrmPersonalizationFarmInputSchema
>;

export type CrmPersonalizationFarmPayload = {
	campaignName: string;
	crmSource: 'r26_crm' | 'hubspot' | 'salesforce' | 'csv_parquet';
	baseTemplateId: string;
	baseLayerCacheKey: string;
	targetBatchSize: number;
	workerConcurrency: number;
	priorityTier: 'standard' | 'high' | 'burst_priority';
	r03ThrottleRps: number;
	ephemeralPiiWipeTtlSeconds: number;
	r25DeliveryChannel: 'email_embed' | 'webhook_callback' | 's3_manifest';
	deltaFields: Array<z.infer<typeof CrmDeltaFieldSchema>>;
	pipelineStages: Array<z.infer<typeof CrmFarmStageSchema>>;
	topologicalOrder: string[];
	encryptedPiiManifest: {
		ivHex: string;
		tagHex: string;
		ciphertextHex: string;
		sha256: string;
	} | null;
	estimatedCogsPerVideoUsd: number;
	estimatedTotalCogsUsd: number;
	estimatedDurationMinutes: number;
	farmManifestHash: string;
	farmManifestSignature: string;
};
