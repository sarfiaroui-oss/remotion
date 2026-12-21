import {z} from 'zod';

const COMMIT_SHA_HEX_REGEX = /^[0-9a-fA-F]{7,40}$/;
const HMAC_SHA256_HEX_REGEX = /^[0-9a-fA-F]{64}$/;

export const FrameCommentSchema = z.object({
	id: z.string().trim().min(1).max(120),
	frame: z.number().int().min(0),
	author: z.string().trim().min(1).max(160),
	body: z.string().trim().min(1).max(4000),
	lamportTs: z.number().int().min(0),
});

export type FrameComment = z.infer<typeof FrameCommentSchema>;

export const PropOverrideSchema = z.object({
	propKey: z.string().trim().min(1).max(160),
	value: z.union([z.string(), z.number().finite(), z.boolean()]),
	frame: z.number().int().min(0),
	lamportTs: z.number().int().min(0),
});

export type PropOverride = z.infer<typeof PropOverrideSchema>;

export const CreateFrameReviewPortalInputSchema = z.object({
	reviewTitle: z.string().trim().min(1).max(200),
	compositionId: z.string().trim().min(1).max(120),
	pinnedCommitSha: z
		.string()
		.trim()
		.regex(
			COMMIT_SHA_HEX_REGEX,
			'pinnedCommitSha must be a 7-40 character hexadecimal Git commit SHA',
		),
	targetCommitSha: z
		.string()
		.trim()
		.regex(
			COMMIT_SHA_HEX_REGEX,
			'targetCommitSha must be a 7-40 character hexadecimal Git commit SHA',
		),
	r22GuestLinkTokenHex: z
		.string()
		.trim()
		.regex(
			HMAC_SHA256_HEX_REGEX,
			'r22GuestLinkTokenHex must be a 64-character hexadecimal HMAC-SHA256 signature',
		),
	guestLinkExpiresAtMs: z.number().int().positive(),
	syncLatencyMs: z.number().finite().min(0).default(24),
	comments: z.array(FrameCommentSchema).min(1),
	propOverrides: z.array(PropOverrideSchema).default([]),
});

export type CreateFrameReviewPortalInput = z.infer<
	typeof CreateFrameReviewPortalInputSchema
>;

export const UpdateFrameReviewPortalInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	reviewTitle: z.string().trim().min(1).max(200).optional(),
	targetCommitSha: z
		.string()
		.trim()
		.regex(
			COMMIT_SHA_HEX_REGEX,
			'targetCommitSha must be a 7-40 character hexadecimal Git commit SHA',
		)
		.optional(),
	r22GuestLinkTokenHex: z
		.string()
		.trim()
		.regex(
			HMAC_SHA256_HEX_REGEX,
			'r22GuestLinkTokenHex must be a 64-character hexadecimal HMAC-SHA256 signature',
		)
		.optional(),
	guestLinkExpiresAtMs: z.number().int().positive().optional(),
	syncLatencyMs: z.number().finite().min(0).optional(),
	comments: z.array(FrameCommentSchema).min(1).optional(),
	propOverrides: z.array(PropOverrideSchema).optional(),
});

export type UpdateFrameReviewPortalInput = z.infer<
	typeof UpdateFrameReviewPortalInputSchema
>;

export interface FrameReviewPortalPayload {
	reviewTitle: string;
	compositionId: string;
	pinnedCommitSha: string;
	targetCommitSha: string;
	guestLinkVerified: boolean;
	guestLinkExpiresAtMs: number;
	syncLatencyMs: number;
	syncSlaMet: boolean;
	comments: FrameComment[];
	propOverrides: PropOverride[];
	mergedCommentCount: number;
	mergedPropOverrideCount: number;
	reviewStateDigestSha256: string;
	portalSignatureHmac: string;
}
