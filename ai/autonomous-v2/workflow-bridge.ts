import {z} from 'zod';
import {
	assertSsrfSafeUrl,
	canonicalSha256,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {
	DeliveryError,
	fail,
	type Task,
	type Change,
	type Context,
} from '../../core/platform/domain';
import {R09_FEATURE_REGISTRY} from '../../core/platform/feature_registry';
import type {Run} from './self_optimizing_autonomous_domain_agent_v2_schema';

const settings = z.record(
	z.string(),
	z.strictObject({
		origin: z.url().max(300),
		target: z.url().max(500),
		actor: z.string().min(1).max(100),
		apiKey: z.string().min(32),
		signingKey: z.string().min(32),
		kid: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
	}),
);

// Only a deployer can select the F13 service and the R03 receiver. Freeze the
// route and signing identity for retries, without retaining provider keys.
export function bridgeConfig(c: Context) {
	try {
		const all = settings.parse(JSON.parse(c.env.R09_AGENT_BRIDGES ?? '{}'));
		if (!Object.hasOwn(all, c.tenant)) throw Error();
		const dest = all[c.tenant];
		for (const raw of [dest.origin, dest.target]) {
			const url = new URL(raw);
			if (url.username || url.password || url.search || url.hash) throw Error();
			if (
				!(
					c.env.R09_LOCAL_WORKERS === '1' &&
					url.hostname === '127.0.0.1' &&
					url.protocol === 'http:'
				)
			)
				assertSsrfSafeUrl(raw);
		}
		const {origin, target, actor, kid} = dest;
		if (new URL(origin).origin !== origin || dest.apiKey === dest.signingKey)
			throw Error();
		return {...dest, route: canonicalSha256([origin, target, actor, kid])};
	} catch {
		return fail(503, 'FANOUT_UNAVAILABLE');
	}
}

async function receive(response: Response, expected: number) {
	if (response.status !== expected) {
		await response.body?.cancel();
		throw new DeliveryError(
			'BRIDGE_HTTP_' + response.status,
			[408, 429].includes(response.status) || response.status >= 500,
		);
	}
	const reader = response.body?.getReader();
	if (!reader) throw new DeliveryError('BRIDGE_EMPTY', false);
	const bytes = new Uint8Array(16384);
	let count = 0;
	try {
		for (;;) {
			const part = await reader.read();
			if (part.done) break;
			if (count + part.value.byteLength > bytes.length)
				throw new DeliveryError('BRIDGE_SIZE', false);
			bytes.set(part.value, count);
			count += part.value.byteLength;
		}
	} finally {
		await reader.cancel();
	}
	try {
		return JSON.parse(
			new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, count)),
		) as unknown;
	} catch {
		throw new DeliveryError('BRIDGE_JSON', false);
	}
}

export async function dispatch({
	ctx,
	row,
	signal,
}: Task<Run>): Promise<Change<Run>> {
	const p = row.payload;
	const cfg = bridgeConfig(ctx);
	const path = R09_FEATURE_REGISTRY.find(
		(f) => f.featureId === 'R09-F13',
	)?.primaryRoute;
	if (
		!path ||
		!p.handoff ||
		p.handoff.route !== cfg.route ||
		!p.output ||
		p.spent !== p.reserved ||
		!p.review?.allowed
	)
		throw new DeliveryError('BRIDGE_CONFIG_CHANGED', false);
	const options = {
		signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
		redirect: 'error' as const,
	};
	const headers = {'x-api-key': cfg.apiKey};
	const auth = await receive(
		await fetch(cfg.origin + '/api/v2/session/bootstrap', {
			...options,
			headers,
		}),
		200,
	);
	const identity = z
		.strictObject({
			tenantId: z.literal(ctx.tenant),
			actorId: z.literal(cfg.actor),
			roles: z.array(z.string()),
		})
		.safeParse(auth);
	if (
		!identity.success ||
		!identity.data.roles.some((r) =>
			['render:writer', 'render:operator', 'admin'].includes(r),
		)
	)
		throw new DeliveryError('BRIDGE_IDENTITY', false);

	const eventKey = canonicalSha256([
		'r09-bulk-v1',
		ctx.tenant,
		ctx.id,
		p.digest,
	]);
	const grant = {
		eventKey,
		tenant: ctx.tenant,
		run: ctx.id,
		plan: p.digest,
		owner: p.subject,
		reviewer: p.review.reviewer,
		goal: p.request.goal,
		count: p.request.bulkVideoCount,
		reservedCents: p.reserved,
		artifact: canonicalSha256(p.output),
		kid: cfg.kid,
	};
	const input = {
		bridgeName: 'agent-bulk',
		targetWebhookUrl: cfg.target,
		events: [
			{
				eventKey,
				source: '/remotion/R09-F35',
				type: 'com.atelier.r09.bulk.approved.v1',
				subject: ctx.id,
				data: {
					...grant,
					signature: hmacSha256Sign(stableSerialize(grant), cfg.signingKey),
				},
			},
		],
	};
	const ack = await receive(
		await fetch(cfg.origin + path, {
			...options,
			method: 'POST',
			headers: {
				...headers,
				'Content-Type': 'application/json',
				'Idempotency-Key': eventKey,
			},
			body: stableSerialize(input),
		}),
		201,
	);
	const receipt = z
		.object({
			id: z.uuid(),
			status: z.literal('ENQUEUED'),
			version: z.literal(1),
			payload: z.object({actor: z.literal(cfg.actor), input: z.unknown()}),
		})
		.safeParse(ack);
	if (
		!receipt.success ||
		stableSerialize(receipt.data.payload.input) !== stableSerialize(input)
	)
		throw new DeliveryError('BRIDGE_RECEIPT', false);
	return {
		status: 'HANDED_OFF',
		lane: null,
		payload: {
			...p,
			handoff: {route: cfg.route, id: receipt.data.id},
			failure: null,
		},
	};
}
