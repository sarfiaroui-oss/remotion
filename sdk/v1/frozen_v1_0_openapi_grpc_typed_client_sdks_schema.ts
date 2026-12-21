import {z} from 'zod';

export const R09F16_EVENT_TYPE =
	'com.atelier.r09.frozen_v1_0_openapi_grpc_typed_client_sdks.v1' as const;

export const SdkTargetLanguageSchema = z.enum([
	'typescript',
	'python',
	'go',
	'rust',
]);

export type SdkTargetLanguage = z.infer<typeof SdkTargetLanguageSchema>;

export const SdkGrantStatusSchema = z.enum(['FROZEN', 'DEPRECATED', 'REVOKED']);

export type SdkGrantStatus = z.infer<typeof SdkGrantStatusSchema>;

export const SdkEndpointContractSchema = z.object({
	operationId: z.string().trim().min(1).max(80),
	method: z.enum(['GET', 'POST', 'PATCH', 'DELETE']),
	path: z.string().trim().min(1).max(160),
	requestSchemaHash: z
		.string()
		.regex(
			/^[a-f0-9]{64}$/i,
			'requestSchemaHash must be a 64-character hexadecimal SHA-256 hash',
		),
	responseSchemaHash: z
		.string()
		.regex(
			/^[a-f0-9]{64}$/i,
			'responseSchemaHash must be a 64-character hexadecimal SHA-256 hash',
		),
	breakingChange: z.boolean().default(false),
});

export type SdkEndpointContract = z.infer<typeof SdkEndpointContractSchema>;

export const CreateSdkGrantInputSchema = z.object({
	sdkName: z.string().trim().min(1).max(100),
	contractVersion: z.literal('1.0.0'),
	targetLanguages: z.array(SdkTargetLanguageSchema).min(1).max(4),
	endpoints: z.array(SdkEndpointContractSchema).min(1).max(50),
	scopes: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
	simulateCodegenOutage: z.boolean().optional(),
});

export type CreateSdkGrantInput = z.infer<typeof CreateSdkGrantInputSchema>;

export const UpdateSdkGrantInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: SdkGrantStatusSchema.optional(),
});

export type UpdateSdkGrantInput = z.infer<typeof UpdateSdkGrantInputSchema>;

export type SdkLanguageArtifact = {
	language: SdkTargetLanguage;
	packageName: string;
	artifactSha256: string;
	openapiSpecSha256: string;
	grpcProtoSha256: string;
};

export type SdkGrantPayload = {
	sdkName: string;
	contractVersion: '1.0.0';
	targetLanguages: SdkTargetLanguage[];
	endpoints: SdkEndpointContract[];
	scopes: string[];
	contractFingerprintSha256: string;
	openapiSpecSha256: string;
	grpcProtoSha256: string;
	languageArtifacts: Record<string, SdkLanguageArtifact>;
	degraded: boolean;
	fallbackMode: 'cached_frozen_openapi_bundle' | null;
};

export type SdkRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};
