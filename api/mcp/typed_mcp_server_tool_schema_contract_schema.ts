import {z} from 'zod';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {reviewSchema} from '../../core/platform/workflow-review';
const ref = z.uuid();
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const draft = z.strictObject({templateId: ref});
export const tools = {
	'studio.health': z.strictObject({}),
	'template.compile': draft,
	'render.start': z.strictObject({compositionId: id}),
	'render.cancel': z.strictObject({jobId: ref}),
	'export.publish': z.strictObject({
		exportId: ref,
		target: z.enum(['private', 'team', 'public']),
	}),
	'asset.delete': z.strictObject({assetId: ref}),
	compose: z.strictObject({compositionId: id, templateId: ref}),
	render: z.strictObject({compositionId: id}),
	qa: z.strictObject({artifactId: ref}),
	preview: draft,
	bindAudio: z.strictObject({templateId: ref, assetId: ref}),
	bindData: z.strictObject({templateId: ref, datasetId: ref}),
	export: z.strictObject({artifactId: ref}),
	inspect: draft,
};
export type Tool = keyof typeof tools;
export const toolName = z.enum(Object.keys(tools) as Tool[]);
export const McpToolArgSchema = z
	.strictObject({
		toolName,
		arguments: z.record(z.string(), z.unknown()),
		schemaVersion: z.literal('v1'),
	})
	.superRefine((v, ctx) => {
		const parsed = tools[v.toolName].safeParse(v.arguments);
		if (!parsed.success)
			ctx.addIssue({
				code: 'custom',
				message: 'Invalid tool arguments',
				path: ['arguments'],
			});
	});
export const contracts = Object.keys(tools)
	.sort()
	.map((name) => ({name, inputSchema: z.toJSONSchema(tools[name as Tool])}));
export const contractHash = canonicalSha256({version: '1.0.0', contracts});
export const highRisk = (tool: Tool) =>
	['export.publish', 'asset.delete', 'export'].includes(tool);
export const journal = z.strictObject({
	call: McpToolArgSchema,
	subject: z.string(),
	expires: z.int(),
	digest: z.hash('sha256'),
	review: reviewSchema.nullable(),
	result: z
		.strictObject({
			kind: z.string(),
			sha256: z.hash('sha256'),
			value: z.string().max(32768),
		})
		.nullable(),
	failure: z.string().nullable(),
});
export type Invocation = z.infer<typeof journal>;
export const sample = {
	toolName: 'studio.health',
	schemaVersion: 'v1',
	arguments: {},
};
