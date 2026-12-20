import {z} from 'zod';

export const R09F02_EVENT_TYPE =
	'com.atelier.r09.json_driven_data_to_video_templates.v1' as const;

export const TemplateFieldTransformSchema = z.enum([
	'none',
	'uppercase',
	'currency',
	'date_iso',
]);

export const TemplateFieldBindingSchema = z.object({
	fieldPath: z.string().trim().min(1).max(120),
	sourceColumn: z.string().trim().min(1).max(120),
	transform: TemplateFieldTransformSchema,
	fallbackValue: z.string().nullable(),
});

export const TemplateRecordValueSchema = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.null(),
]);

export const TemplateRecordSchema = z.record(
	z.string(),
	TemplateRecordValueSchema,
);

export const CreateTemplatePipelineInputSchema = z.object({
	templateName: z.string().trim().min(1).max(120),
	compositionId: z.string().trim().min(1).max(120),
	bindings: z.array(TemplateFieldBindingSchema).min(1).max(64),
	records: z.array(TemplateRecordSchema).min(1).max(200),
	maxConcurrency: z.number().int().min(1).max(32).default(4),
	backpressureHighWaterMark: z.number().int().min(4).max(256).default(32),
	simulateWorkerFailure: z.boolean().optional(),
});

export const UpdateTemplatePipelineInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	templateName: z.string().trim().min(1).max(120).optional(),
	maxConcurrency: z.number().int().min(1).max(32).optional(),
	backpressureHighWaterMark: z.number().int().min(4).max(256).optional(),
	records: z.array(TemplateRecordSchema).min(1).max(200).optional(),
});

export type TemplateFieldTransform = z.infer<
	typeof TemplateFieldTransformSchema
>;
export type TemplateFieldBinding = z.infer<typeof TemplateFieldBindingSchema>;
export type TemplateRecordValue = z.infer<typeof TemplateRecordValueSchema>;
export type TemplateRecord = z.infer<typeof TemplateRecordSchema>;
export type TemplatePipelineCreateInput = z.infer<
	typeof CreateTemplatePipelineInputSchema
>;
export type TemplatePipelineUpdateInput = z.infer<
	typeof UpdateTemplatePipelineInputSchema
>;

export type CompiledVideoJob = {
	jobIndex: number;
	compositionId: string;
	props: Record<string, string | null>;
	contentHash: string;
	cacheHit: boolean;
	chunkIndex: number;
};

export type TemplatePipelinePayload = {
	templateName: string;
	compositionId: string;
	bindings: TemplateFieldBinding[];
	records: TemplateRecord[];
	maxConcurrency: number;
	backpressureHighWaterMark: number;
	compiledJobs: CompiledVideoJob[];
	batchCount: number;
	backpressureEvents: number;
	cacheHitCount: number;
	cacheHitRatio: number;
	degraded: boolean;
	fallbackMode: 'sequential_deterministic' | null;
	pipelineChecksum: string;
};
