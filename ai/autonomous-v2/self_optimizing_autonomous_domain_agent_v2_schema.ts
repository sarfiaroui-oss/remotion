import {z} from 'zod';
import {
	validateAcyclicDag,
	canonicalSha256,
} from '../../core/database/r09_batch1_store';
import {fail} from '../../core/platform/domain';
import {reviewSchema} from '../../core/platform/workflow-review';
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/);
export const PlanStepSchema = z.strictObject({
	id,
	action: z.enum(['compose', 'compile', 'qa', 'publish']),
	dependsOn: z.array(id).max(3),
});
export const steps = z.array(PlanStepSchema).min(1).max(12);
export const request = z.strictObject({
	goal: z.string().trim().min(1).max(200),
	maxIterations: z.int().min(1).max(12).default(5),
	budgetCents: z.int().positive().max(100000),
	bulkVideoCount: z.int().min(1).max(10000).default(1),
	planSteps: steps.optional(),
	maxOutputBytes: z.int().min(1).max(30000).default(30000),
});
export const run = z.strictObject({
	request,
	subject: z.string(),
	review: reviewSchema.nullable(),
	digest: z.hash('sha256'),
	order: z.array(PlanStepSchema).max(12),
	reserved: z.int().nonnegative(),
	spent: z.int().nonnegative(),
	cursor: z.int().nonnegative(),
	history: z
		.array(
			z.strictObject({
				id,
				sha: z.hash('sha256'),
				cost: z.int().nonnegative(),
				compensated: z.boolean(),
			}),
		)
		.max(12),
	preview: z.string().max(30000),
	output: z.string().max(30000).nullable(),
	failure: z.string().nullable(),
	degraded: z.boolean(),
	handoff: z
		.strictObject({route: z.hash('sha256'), id: z.uuid().nullable()})
		.nullish(),
});
export type Run = z.infer<typeof run>;
export const localPlan: Run['order'] = [
	{id: 'board', action: 'compose', dependsOn: []},
	{id: 'script', action: 'compile', dependsOn: ['board']},
	{id: 'quality', action: 'qa', dependsOn: ['script']},
	{id: 'release', action: 'publish', dependsOn: ['quality']},
];
export const sample = {
	goal: 'A short product introduction',
	budgetCents: 100,
	planSteps: localPlan,
};
const prices = {compose: 1, compile: 3, qa: 2, publish: 1};
export const price = (step: z.infer<typeof PlanStepSchema>, count: number) =>
	prices[step.action] * count;
export function bind(plan: unknown, subject: string, input: Run['request']) {
	const list = steps.parse(plan);
	const order = validateAcyclicDag(list, 12).map(
		(s) => list.find((x) => x.id === s)!,
	);
	if (order.length > input.maxIterations) fail(409, 'ITERATION_LIMIT');
	const required = {
		compose: null,
		compile: 'compose',
		qa: 'compile',
		publish: 'qa',
	};
	if (new Set(order.map((s) => s.action)).size !== order.length)
		fail(400, 'DUPLICATE_ACTION');
	for (const step of order) {
		const needs = required[step.action];
		if (
			needs
				? step.dependsOn.length !== 1 ||
					!order.some((x) => x.action === needs && x.id === step.dependsOn[0])
				: step.dependsOn.length
		)
			fail(400, 'INVALID_PARENT');
	}
	if (input.bulkVideoCount > 1 && order.at(-1)?.action !== 'publish')
		fail(400, 'INCOMPLETE_BATCH');
	const reserved = order.reduce(
		(n, s) => n + price(s, input.bulkVideoCount),
		0,
	);
	if (reserved > input.budgetCents) fail(409, 'BUDGET_EXHAUSTED');
	const digest = canonicalSha256({subject, order, input, reserved});
	return {order, digest, reserved};
}
