import {z} from 'zod';

export const R09F44_FEATURE_ID = 'R09-F44';
export const R09F44_EVENT_TYPE =
	'com.atelier.r09.multi_region_lambda_gpu_edge_router.v1';

export const GeoPinSchema = z.enum(['EU', 'US', 'IN', 'GLOBAL']);
export type GeoPin = z.infer<typeof GeoPinSchema>;

export const TargetRegionSchema = z.enum([
	'eu-central-1',
	'eu-west-1',
	'us-east-1',
	'us-west-2',
	'ap-south-1',
]);
export type TargetRegion = z.infer<typeof TargetRegionSchema>;

export const GpuClassSchema = z.enum(['L4', 'A10G', 'T4', 'ARM64_GRAVITON']);
export type GpuClass = z.infer<typeof GpuClassSchema>;

export const LambdaGpuRouteStatusSchema = z.enum([
	'DISPATCHED',
	'DEGRADED',
	'DRAINED',
]);
export type LambdaGpuRouteStatus = z.infer<typeof LambdaGpuRouteStatusSchema>;

export const GEO_PIN_ALLOWED_REGIONS: Readonly<
	Record<Exclude<GeoPin, 'GLOBAL'>, readonly TargetRegion[]>
> = {
	EU: ['eu-central-1', 'eu-west-1'],
	US: ['us-east-1', 'us-west-2'],
	IN: ['ap-south-1'],
};

export const CreateLambdaGpuRouteSchema = z.object({
	geoPin: GeoPinSchema.default('GLOBAL'),
	targetRegion: TargetRegionSchema,
	poolEndpointUrl: z.string().url(),
	gpuClass: GpuClassSchema.default('L4'),
	coldStartMs: z.number().nonnegative().max(30000).default(420),
	gpuPoolExhausted: z.boolean().default(false),
});
export type CreateLambdaGpuRouteInput = z.infer<
	typeof CreateLambdaGpuRouteSchema
>;

export const UpdateLambdaGpuRouteSchema = z.object({
	expectedVersion: z.number().int().min(1),
	targetRegion: TargetRegionSchema.optional(),
	poolEndpointUrl: z.string().url().optional(),
	gpuClass: GpuClassSchema.optional(),
	coldStartMs: z.number().nonnegative().max(30000).optional(),
	gpuPoolExhausted: z.boolean().optional(),
	status: LambdaGpuRouteStatusSchema.optional(),
});
export type UpdateLambdaGpuRouteInput = z.infer<
	typeof UpdateLambdaGpuRouteSchema
>;

export type EffectiveCompute = GpuClass | 'ARM64_CPU_SPILLBACK';

export type LambdaGpuRoutePayload = {
	geoPin: GeoPin;
	targetRegion: TargetRegion;
	poolEndpointUrl: string;
	gpuClass: GpuClass;
	effectiveCompute: EffectiveCompute;
	coldStartMs: number;
	coldStartSlaMet: boolean;
	gpuPoolExhausted: boolean;
	routeDigest: string;
	dispatchTicketSignature: string;
	degraded: boolean;
};
