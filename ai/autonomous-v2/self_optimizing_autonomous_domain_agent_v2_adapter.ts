import {z} from 'zod';
import {
	canonicalSha256,
	stableSerialize,
	hmacSha256Sign,
	hmacSha256Verify,
	assertSsrfSafeUrl,
} from '../../core/database/r09_batch1_store';
import {compileFeatureArtifact} from '../../core/platform/artifact_compiler';
import {
	DeliveryError,
	type Context,
	type Task,
	type Change,
} from '../../core/platform/domain';
import {approved} from '../../core/platform/workflow-review';
import {
	bind,
	steps,
	price,
	type Run,
	localPlan,
} from './self_optimizing_autonomous_domain_agent_v2_schema';
import {dispatch} from './workflow-bridge';
export function preview(c: Context, goal: string) {
	return compileFeatureArtifact('R09-F02', c.id, c.tenant, {
		title: goal,
		width: 960,
		height: 540,
		fps: 30,
		durationInFrames: 150,
	}).contentText;
}
export function compensate(p: Run, reason: string): Change<Run> {
	return {
		lane: null,
		status: 'ROLLED_BACK',
		payload: {
			...p,
			output: null,
			failure: reason,
			history: p.history.map((s) => ({...s, compensated: true})),
		},
	};
}
async function planner({
	ctx,
	row,
	delivery,
	signal,
}: Task<Run>): Promise<Change<Run>> {
	const p = row.payload,
		url = ctx.env.R09_PLANNER_URL,
		key = ctx.env.R09_PLANNER_KEY;
	if (!url || !key || key.length < 32)
		throw new DeliveryError('PLANNER_UNAVAILABLE', false);
	if (
		!(
			ctx.env.R09_LOCAL_WORKERS === '1' && new URL(url).hostname === '127.0.0.1'
		)
	)
		assertSsrfSafeUrl(url);
	const body = stableSerialize({
		id: delivery,
		goal: p.request.goal,
		limit: p.request.maxIterations,
		tenant: ctx.tenant,
	});
	const res = await fetch(url, {
		method: 'POST',
		signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
		body,
		headers: {
			'content-type': 'application/json',
			'accept-encoding': 'identity',
			'x-signature': hmacSha256Sign(body, key),
			'idempotency-key': delivery,
		},
		redirect: 'error',
	});
	if (!res.ok)
		throw new DeliveryError(
			'PLANNER_UNAVAILABLE',
			res.status === 429 || res.status >= 500,
		);
	if (res.headers.has('content-encoding')) {
		await res.body?.cancel();
		throw new DeliveryError('PLAN_ENCODING', false);
	}
	const len = Number(res.headers.get('content-length'));
	if (!Number.isInteger(len) || len <= 0 || len > 8192)
		throw new DeliveryError('PLAN_SIZE', false);
	const raw = await res.text();
	if (!hmacSha256Verify(raw, res.headers.get('x-signature') ?? '', key))
		throw new DeliveryError('PLAN_SIGNATURE', false);
	try {
		const plan = z
			.strictObject({id: z.literal(delivery), steps})
			.parse(JSON.parse(raw));
		return {
			payload: {...p, ...bind(plan.steps, p.subject, p.request)},
			status: 'PENDING_APPROVAL',
			lane: null,
		};
	} catch {
		throw new DeliveryError('PLAN_CONTRACT', false);
	}
}
export function offline(p: Run, reason: string): Change<Run> {
	try {
		return {
			status: 'PENDING_APPROVAL',
			lane: null,
			payload: {
				...p,
				...bind(localPlan, p.subject, p.request),
				failure: reason,
				degraded: true,
			},
		};
	} catch {
		return compensate(p, 'NO_SAFE_PLAN');
	}
}
export async function advance(task: Task<Run>): Promise<Change<Run>> {
	const {ctx, row} = task,
		p = row.payload;
	if (row.status === 'PLANNING') return planner(task);
	if (
		!approved(ctx, p.subject, p.digest, p.review) ||
		bind(p.order, p.subject, p.request).digest !== p.digest
	)
		return compensate(p, 'POLICY_CHANGED');
	if (row.status === 'DISPATCHING') return dispatch(task);
	const step = p.order[p.cursor];
	if (!step || p.cursor >= p.request.maxIterations)
		return compensate(p, 'ITERATION_LIMIT');
	const cost = price(step, p.request.bulkVideoCount);
	if (p.spent + cost > p.reserved) return compensate(p, 'SPEND_LIMIT');
	const content = compileFeatureArtifact('R09-F02', ctx.id, ctx.tenant, {
		title: p.request.goal,
		width: 1920,
		height: 1080,
		fps: 30,
		durationInFrames: 150,
	}).contentText;
	let output = step.action === 'compose' ? p.preview : content;
	if (step.action === 'qa') {
		// Only parse TSX emitted by the trusted compiler. Never evaluate a user expression.
		const transpiler = new Bun.Transpiler({loader: 'tsx'});
		const compiled = transpiler.transformSync(content);
		if (!compiled.length) return compensate(p, 'EMPTY_MODULE');
	}
	if (step.action === 'publish') {
		const digest = canonicalSha256(content);
		const manifest = {
			digest,
			tenant: ctx.tenant,
			owner: p.subject,
			plan: p.digest,
			revision: row.version,
			content,
		};
		output = stableSerialize({
			...manifest,
			signature: hmacSha256Sign(stableSerialize(manifest), ctx.secret),
		});
	}
	if (
		step.action === 'qa' &&
		(p.output !== content ||
			new TextEncoder().encode(content).length > p.request.maxOutputBytes)
	)
		return compensate(p, 'QA_REGRESSION');
	const history = [
		...p.history,
		{id: step.id, sha: canonicalSha256(output), cost, compensated: false},
	];
	const done = history.length === p.order.length;
	return {
		status: done ? (p.handoff ? 'DISPATCHING' : 'COMPLETED') : 'RUNNING',
		lane: done ? (p.handoff ? 'outbox:' + p.handoff.route : null) : ctx.id,
		payload: {
			...p,
			history,
			spent: p.spent + cost,
			cursor: p.cursor + 1,
			output,
		},
	};
}
