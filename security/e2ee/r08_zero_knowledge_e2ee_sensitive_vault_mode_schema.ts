import {z} from 'zod';

export const R09F18_EVENT_TYPE =
	'com.atelier.r09.r08_zero_knowledge_e2ee_sensitive_vault_mode.v1' as const;

export const CreateVaultItemInputSchema = z.object({
	vaultName: z.string().min(1).max(120),
	keyVersion: z.number().int().min(1).max(1000).default(1),
	clientCiphertextB64: z.string().min(16).max(65536),
	clientKeyCommitmentSha256: z.string().regex(/^[a-f0-9]{64}$/i),
	allowedSubjectIds: z.array(z.string().min(1).max(80)).min(1).max(32),
	requiredRelation: z
		.enum(['vault_owner', 'vault_decryptor', 'vault_auditor'])
		.default('vault_decryptor'),
	simulateKmsOutage: z.boolean().optional(),
});

export const UpdateVaultItemInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	rotateToKeyVersion: z.number().int().min(2).max(1000).optional(),
	status: z.enum(['SEALED', 'ROTATING', 'LOCKED']).optional(),
});

export type CreateVaultItemInput = z.infer<typeof CreateVaultItemInputSchema>;

export type E2eeVaultPayload = {
	vaultName: string;
	keyVersion: number;
	envelopeIvB64: string;
	envelopeTagB64: string;
	envelopeCiphertextB64: string;
	clientKeyCommitmentSha256: string;
	allowedSubjectIds: string[];
	requiredRelation: 'vault_owner' | 'vault_decryptor' | 'vault_auditor';
	rebacVerified: boolean;
	vaultAuditDigestSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	sealedAt: string;
};
