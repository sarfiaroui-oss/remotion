import {z} from 'zod';

export const R09F19_EVENT_TYPE =
	'com.atelier.r09.zero_friction_importer_interactive_templates.v1' as const;

export const OnboardingSourceKindSchema = z.enum([
	'figma',
	'after_effects',
	'json_timeline',
	'csv_batch',
]);

export type OnboardingSourceKind = z.infer<typeof OnboardingSourceKindSchema>;

export const OnboardingStageSchema = z.enum([
	'IMPORTED',
	'MAPPED',
	'PREVIEWED',
	'PUBLISHED',
]);

export type OnboardingStage = z.infer<typeof OnboardingStageSchema>;

export const CreateOnboardingImportInputSchema = z.object({
	projectName: z.string().trim().min(1).max(120),
	sourceKind: OnboardingSourceKindSchema,
	sourceAssetUrl: z.string().trim().min(1).nullable().optional(),
	templateSlug: z.string().trim().min(1).max(80),
	fieldMappings: z.record(z.string(), z.string()),
	simulateImporterOutage: z.boolean().optional(),
});

export type CreateOnboardingImportInput = z.infer<
	typeof CreateOnboardingImportInputSchema
>;

export const UpdateOnboardingImportInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	nextStage: OnboardingStageSchema,
});

export type UpdateOnboardingImportInput = z.infer<
	typeof UpdateOnboardingImportInputSchema
>;

export type OnboardingProgressPayload = {
	projectName: string;
	sourceKind: OnboardingSourceKind;
	sourceAssetUrl: string | null;
	templateSlug: string;
	fieldMappings: Record<string, string>;
	stage: OnboardingStage;
	progressPercent: number;
	templateBindingSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
};

export const STAGE_PROGRESS_PERCENT: Readonly<Record<OnboardingStage, number>> =
	{
		IMPORTED: 25,
		MAPPED: 50,
		PREVIEWED: 75,
		PUBLISHED: 100,
	};

export const ALLOWED_NEXT_STAGE: Readonly<
	Record<OnboardingStage, OnboardingStage | null>
> = {
	IMPORTED: 'MAPPED',
	MAPPED: 'PREVIEWED',
	PREVIEWED: 'PUBLISHED',
	PUBLISHED: null,
};
