import {z} from 'zod';

export const AutonomousNlCreateSchema = z.object({
	name: z.string().min(2).max(120),
	naturalLanguageBrief: z.string().min(10).max(2000),
	mcpToolCalls: z
		.array(
			z.enum([
				'remotion.compileSceneGraph',
				'remotion.bindAudioCues',
				'remotion.bindDataFeed',
				'remotion.renderDistributed',
				'remotion.previewFrameDiff',
			]),
		)
		.min(1),
	targetWorkflow: z
		.enum([
			'abm_sales',
			'stem_lesson',
			'hindi_short',
			'bi_wrapped',
			'release_demo',
		])
		.default('abm_sales'),
	bulkVideoCount: z.number().int().min(1).max(1000000).default(1),
	r38AstSafetyPassed: z.boolean().default(true),
	storyboard540pApproved: z.boolean().default(true),
	rollbackCompSha: z.string().min(7).max(64).default('85d7552fd5bd5554'),
});

export const AutonomousNlUpdateSchema = z.object({
	expectedVersion: z.number().int().positive(),
	name: z.string().min(2).max(120).optional(),
	storyboard540pApproved: z.boolean().optional(),
	bulkVideoCount: z.number().int().min(1).max(1000000).optional(),
});

export const AutonomousNlPayloadSchema = AutonomousNlCreateSchema.extend({
	boundaryRuleVerified: z.literal(true),
	executionMode: z.enum(['single_run', 'r03_fanout_dag']),
	hitlGateStatus: z.enum(['approved_540p', 'awaiting_storyboard_review']),
	sceneGraphHashSha256: z.string().length(64),
	signatureHex: z.string().length(64),
	auditSummary: z.string(),
});

export type AutonomousNlCreateInput = z.infer<typeof AutonomousNlCreateSchema>;
export type AutonomousNlUpdateInput = z.infer<typeof AutonomousNlUpdateSchema>;
export type AutonomousNlPayload = z.infer<typeof AutonomousNlPayloadSchema>;
