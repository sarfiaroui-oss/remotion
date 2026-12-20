import {z} from 'zod';

export const ComplianceProfileSchema = z.enum(['HIPAA', 'PCI_DSS', 'SOC2']);
export type ComplianceProfile = z.infer<typeof ComplianceProfileSchema>;

export const EncryptedEnvelopeSchema = z.object({
	ivB64: z.string().min(8),
	authTagB64: z.string().min(8),
	ciphertextB64: z.string().min(4),
});

export type EncryptedEnvelope = z.infer<typeof EncryptedEnvelopeSchema>;

export const CreateEnclaveRenderInputSchema = z.object({
	jobName: z.string().trim().min(1).max(160),
	compositionId: z.string().trim().min(1).max(120),
	complianceProfiles: z.array(ComplianceProfileSchema).min(1).max(3),
	encryptedPayloadEnvelope: EncryptedEnvelopeSchema,
	usePrewarmedEnclavePool: z.boolean().default(true),
	plaintextDiskWriteRequested: z.boolean().default(false),
	frameCount: z.number().int().min(1).max(36_000).default(300),
});

export type CreateEnclaveRenderInput = z.infer<
	typeof CreateEnclaveRenderInputSchema
>;

export const UpdateEnclaveRenderInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	jobName: z.string().trim().min(1).max(160).optional(),
	usePrewarmedEnclavePool: z.boolean().optional(),
});

export type UpdateEnclaveRenderInput = z.infer<
	typeof UpdateEnclaveRenderInputSchema
>;

export interface EnclaveRenderPayload {
	jobName: string;
	compositionId: string;
	complianceProfiles: ComplianceProfile[];
	enclaveSlotId: string;
	enclaveAllocationMode: 'PREWARMED_POOL' | 'COLD_BOOT';
	enclaveAttachLatencyMs: number;
	decryptedByteLength: number;
	ramZeroizedVerified: boolean;
	plaintextDiskWrites: 0;
	frameCount: number;
	pcr0MeasurementSha256: string;
	enclaveAttestationDigestSha256: string;
	ed25519AttestationSigB64Url: string;
	ed25519PublicKeyPem: string;
}
