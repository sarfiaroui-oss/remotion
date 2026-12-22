import {resolve4} from 'node:dns/promises';
import {request} from 'node:https';
import {isIPv4} from 'node:net';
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
	type Context,
	type Task,
} from '../../core/platform/domain';
import type {Bridge} from './r03_cloudevents_durable_workflow_bridge_schema';
const endpoints = z.array(
	z.strictObject({
		tenant: z.string(),
		url: z.url(),
		kid: z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/),
		key: z.string().min(32),
		replyDomain: z.string().nullable(),
		feedKey: z.string().min(32).nullable(),
	}),
);
export function destination(c: Context, target: string) {
	const found = endpoints
		.parse(JSON.parse(c.env.R09_WEBHOOKS ?? '[]'))
		.find((x) => x.tenant === c.tenant && x.url === target);
	if (!found) fail(403, 'DESTINATION_DENIED');
	const url = new URL(target);
	if (url.username || url.password || url.search || url.hash)
		fail(400, 'INVALID_DESTINATION');
	const local =
		c.env.R09_LOCAL_WORKERS === '1' &&
		url.protocol === 'http:' &&
		url.hostname === '127.0.0.1';
	if (!local) {
		assertSsrfSafeUrl(target);
		if (url.port || url.hostname.includes(':'))
			fail(400, 'INVALID_DESTINATION');
	}
	return {...found, url, local};
}
// Do not re-resolve the hostname between filtering and connecting. Only IPv4
// destinations are supported until an equivalent IPv6 egress policy exists.
export function pin(ips: string[]) {
	if (!ips.length) throw new DeliveryError('NO_ADDRESS', true);
	for (const ip of ips) {
		const [a, b] = ip.split('.').map(Number);
		if (
			!isIPv4(ip) ||
			[0, 10, 127].includes(a) ||
			a >= 224 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && [0, 168].includes(b)) ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 198 && [18, 19].includes(b))
		)
			throw new DeliveryError('EGRESS_DENIED', false);
	}
	return ips[0];
}
async function post(
	dest: ReturnType<typeof destination>,
	body: string,
	headers: Record<string, string>,
	signal: AbortSignal,
) {
	const {url} = dest;
	const timeout = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
	if (dest.local) {
		const response = await fetch(url, {
			method: 'POST',
			body,
			headers,
			signal: timeout,
			redirect: 'manual',
		});
		await response.body?.cancel();
		return response.status;
	}
	const ip = pin(
		isIPv4(url.hostname)
			? [url.hostname]
			: await Promise.race([
					resolve4(url.hostname),
					new Promise<never>((_, reject) =>
						timeout.addEventListener('abort', () => reject(timeout.reason), {
							once: true,
						}),
					),
				]),
	);
	return new Promise<number>((resolve, reject) => {
		const req = request(
			{
				method: 'POST',
				hostname: ip,
				servername: url.hostname,
				path: url.pathname,
				agent: false,
				rejectUnauthorized: true,
				headers: {...headers, host: url.host},
				signal: timeout,
			},
			(res) => {
				const code = res.statusCode ?? 0;
				res.destroy();
				resolve(code);
			},
		);
		req.on('error', reject);
		req.setTimeout(5000, () => req.destroy(Error('timeout')));
		req.end(body);
	});
}
export async function deliver({row, ctx, signal}: Task<Bridge>) {
	const p = row.payload,
		e = p.input.events[p.receipts.length],
		dest = destination(ctx, p.input.targetWebhookUrl);
	const id = canonicalSha256([ctx.tenant, e.source, e.eventKey]);
	const reply = e.replyDomain
		? 'reply+' +
			hmacSha256Sign(
				stableSerialize([ctx.tenant, id, e.replyDomain]),
				dest.key,
			).slice(0, 48) +
			'@' +
			e.replyDomain
		: null;
	const body = stableSerialize({
		specversion: '1.0',
		id,
		type: e.type,
		source: e.source,
		subject: e.subject,
		time: p.time,
		tenantid: ctx.tenant,
		actorid: p.actor,
		datacontenttype: 'application/json',
		data: {payload: e.data, sku: e.sku ?? null, reply},
	});
	const status = await post(
		dest,
		body,
		{
			'content-type': 'application/cloudevents+json',
			'idempotency-key': id,
			'x-remotion-kid': dest.kid,
			'x-remotion-signature': hmacSha256Sign(body, dest.key),
		},
		signal,
	);
	if (status < 200 || status >= 300)
		throw new DeliveryError(
			'HTTP_' + status,
			status === 408 || status === 429 || status >= 500,
		);
	const receipts = [
		...p.receipts,
		{
			id,
			digest: canonicalSha256(body),
			kid: dest.kid,
			status,
			at: new Date().toISOString(),
		},
	];
	const done = receipts.length === p.input.events.length;
	return {
		status: done ? 'DISPATCHED' : 'ENQUEUED',
		payload: {...p, receipts},
		lane: done ? null : dest.url.href,
	};
}
