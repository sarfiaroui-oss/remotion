import {z} from 'zod';

export const ChartTypeSchema = z.enum(['bar', 'line', 'area', 'scatter']);

export type ChartType = z.infer<typeof ChartTypeSchema>;

export const AxisScaleModeSchema = z.enum(['linear', 'log_clamped']);

export type AxisScaleMode = z.infer<typeof AxisScaleModeSchema>;

export const ChartDataPointSchema = z.object({
	label: z.string().min(1).max(128),
	value: z.number().finite(),
	series: z.string().min(1).max(64).default('default'),
});

export type ChartDataPoint = z.infer<typeof ChartDataPointSchema>;

export const NarrationBeatCueSchema = z.object({
	beatIndex: z.number().int().min(0),
	label: z.string().min(1).max(128),
	startFrame: z.number().int().min(0),
	endFrame: z.number().int().positive(),
	narrationText: z.string().min(1).max(500),
	value: z.number().finite(),
	isOutlier: z.boolean(),
});

export type NarrationBeatCue = z.infer<typeof NarrationBeatCueSchema>;

export const CreateSqlBiChartStorySchema = z.object({
	title: z.string().min(1).max(200),
	sqlQuery: z.string().min(6).max(8000),
	chartType: ChartTypeSchema.default('bar'),
	rowLevelPolicyId: z.string().min(1).max(128),
	allowedRoles: z.array(z.string().min(1).max(64)).min(1).max(64),
	requesterRole: z.string().min(1).max(64).optional(),
	dataPoints: z.array(ChartDataPointSchema).min(1).max(500),
	fps: z.number().int().min(12).max(120).default(30),
	durationFrames: z.number().int().min(30).max(18000).default(300),
	springStiffness: z.number().positive().max(1000).default(180),
	springDamping: z.number().positive().max(200).default(24),
});

export type CreateSqlBiChartStoryInput = z.infer<
	typeof CreateSqlBiChartStorySchema
>;

export const UpdateSqlBiChartStorySchema = z.object({
	expectedVersion: z.number().int().min(1),
	title: z.string().min(1).max(200).optional(),
	sqlQuery: z.string().min(6).max(8000).optional(),
	chartType: ChartTypeSchema.optional(),
	rowLevelPolicyId: z.string().min(1).max(128).optional(),
	allowedRoles: z.array(z.string().min(1).max(64)).min(1).max(64).optional(),
	requesterRole: z.string().min(1).max(64).optional(),
	dataPoints: z.array(ChartDataPointSchema).min(1).max(500).optional(),
	fps: z.number().int().min(12).max(120).optional(),
	durationFrames: z.number().int().min(30).max(18000).optional(),
	springStiffness: z.number().positive().max(1000).optional(),
	springDamping: z.number().positive().max(200).optional(),
	status: z.enum(['READY', 'OUTLIER_CLAMPED', 'ARCHIVED']).optional(),
});

export type UpdateSqlBiChartStoryInput = z.infer<
	typeof UpdateSqlBiChartStorySchema
>;

export type VisxSpringSpec = {
	chartType: ChartType;
	axisScaleMode: AxisScaleMode;
	stiffness: number;
	damping: number;
	componentName: string;
};

export type SqlBiChartStoryPayload = {
	title: string;
	sqlQuery: string;
	chartType: ChartType;
	rowLevelPolicyId: string;
	allowedRoles: string[];
	requesterRole?: string;
	dataPoints: ChartDataPoint[];
	axisScaleMode: AxisScaleMode;
	outlierDetected: boolean;
	outlierIndices: number[];
	minPositiveValue: number | null;
	maxValue: number;
	positiveRangeRatio: number | null;
	narrationBeatCues: NarrationBeatCue[];
	visxSpringSpec: VisxSpringSpec;
	fps: number;
	durationFrames: number;
	storyManifestHash: string;
	storyManifestSignature: string;
};
