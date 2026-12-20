import {z} from 'zod';

const HexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i);

export const CreateBrandTokenLockSchema = z.object({
	brandKitId: z.string().min(2).max(128),
	brandKitWriteLockHeld: z.boolean(),
	lockedPalette: z.array(HexColorSchema).min(1).max(32),
	lockedFonts: z.array(z.string().min(2).max(64)).min(1).max(16),
	usedColors: z.array(HexColorSchema).min(1).max(64),
	usedFonts: z.array(z.string().min(2).max(64)).min(1).max(32),
	explicitOverrideSlots: z.array(z.string().min(2).max(64)).max(16).default([]),
});

export type CreateBrandTokenLockInput = z.infer<
	typeof CreateBrandTokenLockSchema
>;

export const UpdateBrandTokenLockSchema = z.object({
	expectedVersion: z.number().int().min(1),
	usedColors: z.array(HexColorSchema).min(1).max(64).optional(),
	usedFonts: z.array(z.string().min(2).max(64)).min(1).max(32).optional(),
	explicitOverrideSlots: z.array(z.string().min(2).max(64)).max(16).optional(),
	status: z.enum(['LOCKED', 'OVERRIDE_ACTIVE', 'ARCHIVED']).optional(),
});

export type UpdateBrandTokenLockInput = z.infer<
	typeof UpdateBrandTokenLockSchema
>;

export type BrandTokenLockPayload = {
	brandKitId: string;
	brandKitWriteLockHeld: boolean;
	lockedPalette: string[];
	lockedFonts: string[];
	usedColors: string[];
	usedFonts: string[];
	explicitOverrideSlots: string[];
	tokenCompliancePct: number;
	tokenAstDigest: string;
	lockSignature: string;
};
