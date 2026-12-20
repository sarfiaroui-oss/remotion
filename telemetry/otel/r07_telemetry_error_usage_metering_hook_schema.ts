import {z} from 'zod';

export const R09F11_FEATURE_ID = 'R09-F11' as const;
export const R09F11_EVENT_TYPE =
	'com.atelier.r09.r07_telemetry_error_usage_metering_hook.v1' as const;
export const R09F11_SOURCE = 'urn:remotion:r09:telemetry-metering:f11' as const;

export const TelemetrySpanSchema = z.object({
	spanId: z.string().min(1).max(64),
	traceId: z.string().min(1).max(64),
	operation: z.string().min(1).max(120),
	durationMs: z.number().nonnegative(),
	isError: z.boolean(),
	costUsd: z.number().nonnegative().default(0),
	attributes: z
		.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
		.default({}),
});

export const CreateTelemetryWindowInputSchema = z.object({
	windowName: z.string().min(1).max(120),
	serviceName: z.string().min(1).max(80),
	sloTargetP95Ms: z.number().positive(),
	costAnomalyThresholdUsd: z.number().positive().default(10),
	headSampleRate: z.number().min(0).max(1).default(0.1),
	spans: z.array(TelemetrySpanSchema).min(1).max(200),
	simulateOtelOutage: z.boolean().optional(),
});

export const TelemetryWindowStatusSchema = z.enum([
	'ACTIVE',
	'DEGRADED',
	'CLOSED',
]);

export const UpdateTelemetryWindowInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: TelemetryWindowStatusSchema.optional(),
	sloTargetP95Ms: z.number().positive().optional(),
});

export type TelemetrySpan = z.infer<typeof TelemetrySpanSchema>;
export type CreateTelemetryWindowInput = z.infer<
	typeof CreateTelemetryWindowInputSchema
>;
export type UpdateTelemetryWindowInput = z.infer<
	typeof UpdateTelemetryWindowInputSchema
>;
export type TelemetryWindowStatus = z.infer<typeof TelemetryWindowStatusSchema>;

export type SampledSpanReason =
	| 'ERROR'
	| 'HIGH_LATENCY'
	| 'COST_ANOMALY'
	| 'HEAD_SAMPLED';

export type SampledSpanRecord = {
	spanId: string;
	traceId: string;
	operation: string;
	durationMs: number;
	isError: boolean;
	costUsd: number;
	attributes: Record<string, string | number | boolean>;
	preserved: boolean;
	samplingReasons: SampledSpanReason[];
	headSampleRatio: number;
};

export type TelemetryWindowPayload = {
	windowName: string;
	serviceName: string;
	sloTargetP95Ms: number;
	costAnomalyThresholdUsd: number;
	headSampleRate: number;
	totalSpans: number;
	preservedCount: number;
	droppedCount: number;
	errorCount: number;
	highLatencyCount: number;
	costAnomalyCount: number;
	headSampledCount: number;
	p95DurationMs: number;
	errorRate: number;
	totalCostUsd: number;
	sloBreached: boolean;
	degraded: boolean;
	fallbackMode: 'local_ring_buffer_export' | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
	windowDigestSha256: string;
	sampledSpans: SampledSpanRecord[];
};
