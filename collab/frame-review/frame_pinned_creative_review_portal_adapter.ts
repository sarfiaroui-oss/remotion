import {timingSafeEqual} from 'node:crypto';
import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
} from '../../core/database/r09_batch1_store';
import type {
	CreateFrameReviewPortalInput,
	FrameComment,
	FrameReviewPortalPayload,
	PropOverride,
} from './frame_pinned_creative_review_portal_schema';

const SYNC_SLA_LIMIT_MS = 100;

export function computeR22GuestLinkToken(
	tenantId: string,
	compositionId: string,
	pinnedCommitSha: string,
	signingSecret: string,
): string {
	return hmacSha256Sign(
		`r22-guest:${tenantId}:${compositionId}:${pinnedCommitSha.toLowerCase()}`,
		signingSecret,
	);
}

export function verifyR22GuestLinkAuthorization(params: {
	tenantId: string;
	compositionId: string;
	pinnedCommitSha: string;
	r22GuestLinkTokenHex: string;
	guestLinkExpiresAtMs: number;
	signingSecret: string;
	nowMs?: number;
}): void {
	const nowMs = params.nowMs ?? Date.now();
	if (params.guestLinkExpiresAtMs <= nowMs) {
		throw new DomainHttpError(
			403,
			'R22_GUEST_LINK_UNAUTHORIZED',
			'R22 guest review link has expired',
			{
				guestLinkExpiresAtMs: params.guestLinkExpiresAtMs,
				nowMs,
			},
		);
	}

	const expectedHex = computeR22GuestLinkToken(
		params.tenantId,
		params.compositionId,
		params.pinnedCommitSha,
		params.signingSecret,
	);
	const expectedBuf = Buffer.from(expectedHex, 'hex');
	const providedBuf = Buffer.from(
		params.r22GuestLinkTokenHex.toLowerCase(),
		'hex',
	);

	if (
		expectedBuf.length !== providedBuf.length ||
		!timingSafeEqual(expectedBuf, providedBuf)
	) {
		throw new DomainHttpError(
			403,
			'R22_GUEST_LINK_UNAUTHORIZED',
			'R22 guest review link HMAC-SHA256 signature verification failed',
		);
	}
}

export function assertCommitShaPinMatch(
	pinnedCommitSha: string,
	targetCommitSha: string,
): void {
	if (targetCommitSha.toLowerCase() !== pinnedCommitSha.toLowerCase()) {
		throw new DomainHttpError(
			409,
			'COMMIT_SHA_PIN_MISMATCH',
			`Stale version commit-SHA pin lock rejected mismatch: pinned ${pinnedCommitSha}, target ${targetCommitSha}`,
			{
				pinnedCommitSha: pinnedCommitSha.toLowerCase(),
				targetCommitSha: targetCommitSha.toLowerCase(),
			},
		);
	}
}

function compareCommentsDeterministic(
	a: FrameComment,
	b: FrameComment,
): number {
	if (a.lamportTs !== b.lamportTs) {
		return a.lamportTs - b.lamportTs;
	}
	const bodyCmp = a.body.localeCompare(b.body);
	if (bodyCmp !== 0) {
		return bodyCmp;
	}
	const authorCmp = a.author.localeCompare(b.author);
	if (authorCmp !== 0) {
		return authorCmp;
	}
	return a.frame - b.frame;
}

export function mergeCommentsLww(comments: FrameComment[]): FrameComment[] {
	const merged = new Map<string, FrameComment>();
	for (const comment of comments) {
		const existing = merged.get(comment.id);
		if (!existing || compareCommentsDeterministic(comment, existing) > 0) {
			merged.set(comment.id, comment);
		}
	}
	return Array.from(merged.values()).sort((a, b) => {
		if (a.frame !== b.frame) {
			return a.frame - b.frame;
		}
		return a.id.localeCompare(b.id);
	});
}

function comparePropOverridesDeterministic(
	a: PropOverride,
	b: PropOverride,
): number {
	if (a.lamportTs !== b.lamportTs) {
		return a.lamportTs - b.lamportTs;
	}
	return String(a.value).localeCompare(String(b.value));
}

export function mergePropOverridesLww(
	propOverrides: PropOverride[],
): PropOverride[] {
	const merged = new Map<string, PropOverride>();
	for (const override of propOverrides) {
		const key = `${override.propKey}@${override.frame}`;
		const existing = merged.get(key);
		if (
			!existing ||
			comparePropOverridesDeterministic(override, existing) > 0
		) {
			merged.set(key, override);
		}
	}
	return Array.from(merged.values()).sort((a, b) => {
		if (a.frame !== b.frame) {
			return a.frame - b.frame;
		}
		return a.propKey.localeCompare(b.propKey);
	});
}

export function buildSignedReviewPortalPayload(params: {
	tenantId: string;
	reviewTitle: string;
	compositionId: string;
	pinnedCommitSha: string;
	targetCommitSha: string;
	guestLinkVerified: boolean;
	guestLinkExpiresAtMs: number;
	syncLatencyMs: number;
	comments: FrameComment[];
	propOverrides: PropOverride[];
	signingSecret: string;
}): FrameReviewPortalPayload {
	const normalizedPinned = params.pinnedCommitSha.toLowerCase();
	const normalizedTarget = params.targetCommitSha.toLowerCase();
	const mergedComments = mergeCommentsLww(params.comments);
	const mergedPropOverrides = mergePropOverridesLww(params.propOverrides);
	const syncSlaMet = params.syncLatencyMs < SYNC_SLA_LIMIT_MS;

	const reviewStateDigestSha256 = canonicalSha256({
		compositionId: params.compositionId,
		pinnedCommitSha: normalizedPinned,
		targetCommitSha: normalizedTarget,
		comments: mergedComments,
		propOverrides: mergedPropOverrides,
	});

	const portalSignatureHmac = hmacSha256Sign(
		`r09-f69:${params.tenantId}:${params.compositionId}:${normalizedPinned}:${reviewStateDigestSha256}:${syncSlaMet ? 1 : 0}`,
		params.signingSecret,
	);

	return {
		reviewTitle: params.reviewTitle,
		compositionId: params.compositionId,
		pinnedCommitSha: normalizedPinned,
		targetCommitSha: normalizedTarget,
		guestLinkVerified: params.guestLinkVerified,
		guestLinkExpiresAtMs: params.guestLinkExpiresAtMs,
		syncLatencyMs: params.syncLatencyMs,
		syncSlaMet,
		comments: mergedComments,
		propOverrides: mergedPropOverrides,
		mergedCommentCount: mergedComments.length,
		mergedPropOverrideCount: mergedPropOverrides.length,
		reviewStateDigestSha256,
		portalSignatureHmac,
	};
}

export function evaluateAndSignFrameReviewPortal(
	tenantId: string,
	input: CreateFrameReviewPortalInput,
	signingSecret: string,
): FrameReviewPortalPayload {
	verifyR22GuestLinkAuthorization({
		tenantId,
		compositionId: input.compositionId,
		pinnedCommitSha: input.pinnedCommitSha,
		r22GuestLinkTokenHex: input.r22GuestLinkTokenHex,
		guestLinkExpiresAtMs: input.guestLinkExpiresAtMs,
		signingSecret,
	});

	assertCommitShaPinMatch(input.pinnedCommitSha, input.targetCommitSha);

	return buildSignedReviewPortalPayload({
		tenantId,
		reviewTitle: input.reviewTitle,
		compositionId: input.compositionId,
		pinnedCommitSha: input.pinnedCommitSha,
		targetCommitSha: input.targetCommitSha,
		guestLinkVerified: true,
		guestLinkExpiresAtMs: input.guestLinkExpiresAtMs,
		syncLatencyMs: input.syncLatencyMs,
		comments: input.comments,
		propOverrides: input.propOverrides,
		signingSecret,
	});
}
