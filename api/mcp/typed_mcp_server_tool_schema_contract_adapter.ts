import {verify, createPublicKey} from 'node:crypto';
import {z} from 'zod';
import {
	canonicalSha256,
	stableSerialize,
	hmacSha256Sign,
	hmacSha256Verify,
	assertSsrfSafeUrl,
} from '../../core/database/r09_batch1_store';
import {
	claim,
	fail,
	DeliveryError,
	type Context,
	type Task,
} from '../../core/platform/domain';
import {approved} from '../../core/platform/workflow-review';
import {highRisk} from './typed_mcp_server_tool_schema_contract_schema';
import {
	contractHash,
	type Invocation,
} from './typed_mcp_server_tool_schema_contract_schema';
const header = z.strictObject({
	alg: z.literal('EdDSA'),
	kid: z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/),
	typ: z.literal('JWT'),
});
const access = z.strictObject({
	iss: z.literal('R22'),
	sub: z.string().min(1),
	aud: z.literal('R09'),
	tenant: z.string(),
	scope: z.string(),
	jti: z.uuid(),
	iat: z.int(),
	exp: z.int(),
	request: z.hash('sha256'),
});
const decode = (s: string) =>
	JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as unknown;
export function authorize(c: Context, call: Invocation['call']) {
	const token = c.headers.get('x-r09-capability') ?? '';
	if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token) || token.length > 4096)
		fail(403, 'CAPABILITY_REQUIRED');
	const [h, p, s] = token.split('.');
	const digest = canonicalSha256([c.tenant, c.actor, contractHash, call]);
	const now = Math.floor(Date.now() / 1000);
	let auth: z.infer<typeof access>;
	try {
		const {kid} = header.parse(decode(h));
		const ring = z
			.record(z.string(), z.string())
			.parse(JSON.parse(c.env.R09_R22_KEYS ?? '{}'));
		if (!Object.hasOwn(ring, kid)) throw Error('kid');
		const key = createPublicKey(ring[kid]);
		if (
			key.asymmetricKeyType !== 'ed25519' ||
			!verify(
				null,
				new TextEncoder().encode(h + '.' + p),
				key,
				Uint8Array.from(Buffer.from(s, 'base64url')),
			)
		)
			throw Error('signature');
		auth = access.parse(decode(p));
	} catch {
		fail(403, 'INVALID_CAPABILITY');
	}
	if (
		auth.tenant !== c.tenant ||
		auth.sub !== c.actor ||
		auth.scope !== 'tools:' + call.toolName ||
		auth.iat > now ||
		auth.exp <= now ||
		auth.exp - auth.iat > 300 ||
		auth.request !== digest
	)
		fail(403, 'CAPABILITY_DENIED');
	claim(c, 'r22', auth.jti);
	return {digest, expires: auth.exp};
}
export async function invoke({ctx, row, signal, delivery}: Task<Invocation>) {
	const p = row.payload,
		url = ctx.env.R09_R38_URL,
		key = ctx.env.R09_R38_KEY;
	if (
		highRisk(p.call.toolName) &&
		!approved(ctx, p.subject, p.digest, p.review)
	)
		throw new DeliveryError('APPROVAL_REQUIRED', false);
	if (p.expires <= Date.now() / 1000) throw new DeliveryError('EXPIRED', false);
	if (!url || !key || key.length < 32)
		throw new DeliveryError('OWN20_PROVIDER_UNAVAILABLE', true);
	const dest = new URL(url);
	if (
		!(
			ctx.env.R09_LOCAL_WORKERS === '1' &&
			dest.protocol === 'http:' &&
			dest.hostname === '127.0.0.1'
		)
	)
		assertSsrfSafeUrl(url);
	const body = stableSerialize({
		jsonrpc: '2.0',
		id: delivery,
		method: 'tools/call',
		params: {name: p.call.toolName, arguments: p.call.arguments},
		authorization: {
			digest: p.digest,
			tenant: ctx.tenant,
			subject: p.subject,
			review: p.review,
			expires: p.expires,
		},
	});
	const res = await fetch(url, {
		signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
		redirect: 'error',
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'x-signature': hmacSha256Sign(body, key),
			'idempotency-key': delivery,
		},
		body,
	});
	if (!res.ok)
		throw new DeliveryError(
			'UPSTREAM_' + res.status,
			res.status === 429 || res.status >= 500,
		);
	const length = Number(res.headers.get('content-length'));
	if (length <= 0 || length > 32768 || !Number.isSafeInteger(length))
		throw new DeliveryError('UNBOUNDED_RESPONSE', false);
	const raw = await res.text();
	if (!hmacSha256Verify(raw, res.headers.get('x-signature') ?? '', key))
		throw new DeliveryError('BAD_SIGNATURE', false);
	const reply = z
		.strictObject({
			jsonrpc: z.literal('2.0'),
			id: z.literal(delivery),
			result: z.strictObject({
				content: z
					.array(z.strictObject({type: z.literal('text'), text: z.string()}))
					.min(1),
				isError: z.literal(false).optional(),
			}),
		})
		.parse(JSON.parse(raw));
	return {
		status: 'EXECUTED',
		lane: null,
		payload: {
			...p,
			result: {kind: 'R38', value: raw, sha256: canonicalSha256(reply)},
		},
	};
}
