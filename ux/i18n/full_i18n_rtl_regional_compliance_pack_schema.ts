import {z} from 'zod';

export const R09F33_EVENT_TYPE =
	'com.atelier.r09.full_i18n_rtl_regional_compliance_pack.v1' as const;

export const R09F33_FEATURE_ID = 'R09-F33' as const;

export const RTL_BASE_LANGUAGES = ['ar', 'he', 'ur', 'fa'] as const;

export const I18N_BUNDLE_GZIP_SLA_BYTES = 15_360;

export const I18nDirectionSchema = z.enum(['ltr', 'rtl']);
export type I18nDirection = z.infer<typeof I18nDirectionSchema>;

export const RegionComplianceProfileSchema = z.enum([
	'GDPR',
	'DPDP',
	'CCPA',
	'GLOBAL',
]);
export type RegionComplianceProfile = z.infer<
	typeof RegionComplianceProfileSchema
>;

export const I18nBundleStatusSchema = z.enum([
	'PUBLISHED',
	'DRAFT',
	'DEPRECATED',
]);
export type I18nBundleStatus = z.infer<typeof I18nBundleStatusSchema>;

export const CreateI18nBundleInputSchema = z.object({
	locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
	direction: I18nDirectionSchema,
	regionComplianceProfile: RegionComplianceProfileSchema.default('GLOBAL'),
	messages: z.record(z.string(), z.string()),
	estimatedGzipBytes: z.number().int().min(1).max(200_000),
	simulateBundleCompileFailure: z.boolean().optional(),
});
export type CreateI18nBundleInput = z.infer<typeof CreateI18nBundleInputSchema>;

export const UpdateI18nBundleInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: I18nBundleStatusSchema.optional(),
});
export type UpdateI18nBundleInput = z.infer<typeof UpdateI18nBundleInputSchema>;

export type I18nBundlePayload = {
	locale: string;
	direction: I18nDirection;
	autoRtlDetected: boolean;
	regionComplianceProfile: RegionComplianceProfile;
	messages: Record<string, string>;
	messageCount: number;
	estimatedGzipBytes: number;
	bundleSizeSlaMet: boolean;
	bundleSha256: string;
	degraded: boolean;
	fallbackMode: 'en_us_default_bundle' | null;
};
