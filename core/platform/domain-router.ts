import {z} from 'zod';
import {
	createNoStoreJsonResponse as json,
	type AuthenticatedPrincipal,
} from '../auth/remotion_auth_guard';
import {type R09UnifiedDatabase} from '../database/r09_unified_store';
import {fail, type Context} from './domain';
import {R09_FEATURE_REGISTRY} from './feature_registry';

const mounted = R09_FEATURE_REGISTRY.filter((f) => f.domain);
export function matchDomain(path: string) {
	const parts = path.match(
		/^(\/api\/v2\/remotion\/[a-z0-9-]+)(?:\/([^/]+)(?:\/(stream))?)?$/,
	);
	if (!parts || parts[2] === 'drafts') return null;
	const feature = mounted.find(
		(f) => f.primaryRoute === parts[1] || f.aliasRoute === parts[1],
	);
	if (!feature) return null;
	const rpc = parts[2] === 'rpc' && !parts[3];
	return {
		feature,
		id: rpc ? null : (parts[2] ?? null),
		action: rpc ? 'rpc' : (parts[3] ?? null),
	};
}
export async function routeDomain(
	args: NonNullable<ReturnType<typeof matchDomain>> & {
		req: Request;
		store: R09UnifiedDatabase;
		principal: AuthenticatedPrincipal;
		secret: string;
		env: Context['env'];
		bodyReader: (req: Request) => Promise<unknown>;
		events: () => Response;
	},
) {
	const {req, feature, id, action} = args;
	if (id && !z.uuid().safeParse(id).success) fail(400, 'INVALID_ID');
	const allowed =
		action === 'rpc'
			? ['POST']
			: action
				? ['GET']
				: id
					? ['GET', 'PATCH', 'DELETE']
					: ['GET', 'POST'];
	if (!allowed.includes(req.method))
		return json(405, {code: 'METHOD_NOT_ALLOWED'}, {Allow: allowed.join(', ')});
	if (req.method === 'DELETE' && req.body) fail(400, 'UNEXPECTED_BODY');
	const body = ['PATCH', 'POST'].includes(req.method)
		? await args.bodyReader(req)
		: null;
	try {
		return await feature.domain!().handle({...args, body});
	} catch (e) {
		if (e instanceof z.ZodError) fail(400, 'INVALID_INPUT');
		throw e;
	}
}
export function startWorkers(
	store: R09UnifiedDatabase,
	secret: string,
	env: Context['env'],
) {
	let stopped = false;
	const pending = new Set<Promise<void>>();
	const timers = mounted.map((feature) => {
		const run = feature.domain!();
		let busy = false;
		return setInterval(() => {
			if (stopped || busy) return;
			busy = true;
			const task = run
				.tick({store, secret, env, feature})
				.then(() => {})
				.catch(() =>
					console.error(
						JSON.stringify({
							event: 'worker_failure',
							feature: feature.featureId,
						}),
					),
				)
				.finally(() => {
					busy = false;
					pending.delete(task);
				});
			pending.add(task);
		}, 100);
	});
	return async () => {
		stopped = true;
		for (const timer of timers) clearInterval(timer);
		await Promise.all(pending);
	};
}
