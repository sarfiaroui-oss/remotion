import {z} from 'zod';

export const R09F13_EVENT_TYPE =
	'com.atelier.r09.r03_cloudevents_durable_workflow_bridge.v1' as const;

export const WorkflowBridgeStatusSchema = z.enum([
	'ENQUEUED',
	'DISPATCHED',
	'DEGRADED',
]);

export type WorkflowBridgeStatus = z.infer<typeof WorkflowBridgeStatusSchema>;

export const WorkflowEventDataValueSchema = z.union([
	z.string(),
	z.number(),
	z.boolean(),
	z.null(),
]);

export const WorkflowEventItemSchema = z.object({
	eventKey: z.string().min(1).max(80),
	type: z.string().min(1).max(120),
	source: z.string().min(1).max(160),
	subject: z.string().min(1).max(120),
	data: z.record(z.string(), WorkflowEventDataValueSchema),
});

export type WorkflowEventItem = z.infer<typeof WorkflowEventItemSchema>;

export const CreateWorkflowBridgeInputSchema = z.object({
	bridgeName: z.string().min(1).max(120),
	targetWebhookUrl: z.string().min(8).max(500),
	events: z.array(WorkflowEventItemSchema).min(1).max(100),
	simulateBridgeOutage: z.boolean().optional(),
});

export type CreateWorkflowBridgeInput = z.infer<
	typeof CreateWorkflowBridgeInputSchema
>;

export const UpdateWorkflowBridgeInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: WorkflowBridgeStatusSchema.optional(),
});

export type UpdateWorkflowBridgeInput = z.infer<
	typeof UpdateWorkflowBridgeInputSchema
>;

export type BridgedCloudEvent = {
	specversion: '1.0';
	id: string;
	eventKey: string;
	type: string;
	source: string;
	subject: string;
	time: string;
	datacontenttype: 'application/json';
	tenantid: string;
	actorid: string;
	data: Record<string, string | number | boolean | null>;
	outboxId: string;
	signatureHex: string;
	payloadChecksum: string;
};

export type WorkflowBridgePayload = {
	bridgeName: string;
	targetWebhookUrl: string;
	bridgedEvents: BridgedCloudEvent[];
	eventCount: number;
	outboxIds: string[];
	degraded: boolean;
	fallbackMode: 'durable_outbox_deferred' | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
	lastUpdatedBy: string;
	digestSha256: string;
};
