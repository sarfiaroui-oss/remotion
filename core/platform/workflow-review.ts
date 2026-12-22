import {z} from 'zod';
import {
	hmacSha256Sign,
	hmacSha256Verify,
	stableSerialize,
} from '../database/r09_batch1_store';
import {fail, operator, type Context} from './domain';
export const decision = z.strictObject({
	decision: z.enum(['approve', 'reject']),
});
export const reviewSchema = z.strictObject({
	reviewer: z.string().min(1),
	allowed: z.boolean(),
	at: z.int().positive(),
	signature: z.hash('sha256'),
});
export type Review = z.infer<typeof reviewSchema>;
function material(
	c: Context,
	subject: string,
	digest: string,
	r: Omit<Review, 'signature'>,
) {
	return stableSerialize([
		'r09-review-v1',
		c.tenant,
		c.feature,
		c.id,
		subject,
		digest,
		r.reviewer,
		r.allowed,
		r.at,
	]);
}
export function review(
	c: Context,
	subject: string,
	digest: string,
	raw: unknown,
): Review {
	operator(c);
	if (c.actor === subject) fail(403, 'SELF_APPROVAL');
	const r = {
		reviewer: c.actor,
		allowed: decision.parse(raw).decision === 'approve',
		at: Date.now(),
	};
	return {
		...r,
		signature: hmacSha256Sign(material(c, subject, digest, r), c.secret),
	};
}
export function approved(
	c: Context,
	subject: string,
	digest: string,
	r: Review | null,
) {
	return (
		r !== null &&
		r.allowed &&
		r.reviewer !== subject &&
		hmacSha256Verify(material(c, subject, digest, r), r.signature, c.secret)
	);
}
