import {z} from 'zod';
const label = z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/);
export const WorkflowBridgeStatusSchema = z.enum([
	'ENQUEUED',
	'DISPATCHED',
	'DEAD_LETTER',
	'CANCELLED',
]);
export const item = z.strictObject({
	eventKey: label,
	type: label,
	source: z.string().regex(/^\/[a-zA-Z0-9/_-]{1,150}$/),
	subject: z.string().trim().min(1).max(120),
	data: z.record(
		label,
		z.union([z.string().max(2048), z.number(), z.boolean(), z.null()]),
	),
	sku: z
		.strictObject({
			id: label,
			version: z.int().positive(),
			priceCents: z.int().nonnegative(),
		})
		.optional(),
	replyDomain: z
		.string()
		.regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/)
		.max(180)
		.optional(),
});
export const CreateWorkflowBridgeInputSchema = z
	.strictObject({
		bridgeName: label,
		targetWebhookUrl: z.url().max(500),
		events: z.array(item).min(1).max(100),
	})
	.refine(
		(i) => new Set(i.events.map((e) => e.eventKey)).size === i.events.length,
	);
export const bridge = z.strictObject({
	input: CreateWorkflowBridgeInputSchema,
	time: z.iso.datetime(),
	actor: z.string(),
	receipts: z
		.array(
			z.strictObject({
				id: z.hash('sha256'),
				digest: z.hash('sha256'),
				status: z.int().min(200).max(299),
				at: z.iso.datetime(),
				kid: label,
			}),
		)
		.max(100),
	error: z.string().nullable(),
});
export type Bridge = z.infer<typeof bridge>;
export const sample = {
	bridgeName: 'render',
	targetWebhookUrl: 'https://example.com/hooks/ready',
	events: [
		{
			eventKey: 'render-01',
			source: '/renders',
			type: 'com.atelier.render.complete',
			subject: 'Launch',
			data: {frames: 30},
		},
	],
};
