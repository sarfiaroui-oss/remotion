import {
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import type {
	BrandTokenLockPayload,
	CreateBrandTokenLockInput,
} from './parametric_brand_token_lock_compiler_schema';

export function compileBrandTokenLock(
	tenantId: string,
	input: CreateBrandTokenLockInput,
	signingSecret: string,
): {status: 'LOCKED' | 'OVERRIDE_ACTIVE'; payload: BrandTokenLockPayload} {
	if (!input.brandKitWriteLockHeld) {
		throw new DomainHttpError(
			403,
			'BRAND_KIT_LOCK_REQUIRED',
			'R22 brand-kit write lock is required to compile parametric brand tokens',
		);
	}

	const allowedColors = new Set(
		input.lockedPalette.map((c) => c.toLowerCase()),
	);
	const allowedFonts = new Set(input.lockedFonts.map((f) => f.toLowerCase()));
	const overrideSet = new Set(
		input.explicitOverrideSlots.map((s) => s.toLowerCase()),
	);

	let overrideUsed = false;
	for (const color of input.usedColors) {
		const norm = color.toLowerCase();
		if (!allowedColors.has(norm)) {
			if (overrideSet.has(norm)) {
				overrideUsed = true;
			} else {
				throw new DomainHttpError(
					400,
					'BRAND_TOKEN_VIOLATION',
					`Off-brand color ${color} is not in lockedPalette or explicitOverrideSlots`,
				);
			}
		}
	}

	for (const font of input.usedFonts) {
		const norm = font.toLowerCase();
		if (!allowedFonts.has(norm)) {
			if (overrideSet.has(norm)) {
				overrideUsed = true;
			} else {
				throw new DomainHttpError(
					400,
					'BRAND_TOKEN_VIOLATION',
					`Off-brand font ${font} is not in lockedFonts or explicitOverrideSlots`,
				);
			}
		}
	}

	const status: 'LOCKED' | 'OVERRIDE_ACTIVE' = overrideUsed
		? 'OVERRIDE_ACTIVE'
		: 'LOCKED';
	const canonicalTokens = {
		tenantId,
		brandKitId: input.brandKitId,
		lockedPalette: input.lockedPalette,
		lockedFonts: input.lockedFonts,
		usedColors: input.usedColors,
		usedFonts: input.usedFonts,
		explicitOverrideSlots: input.explicitOverrideSlots,
	};
	const tokenAstDigest = canonicalSha256(canonicalTokens);
	const lockSignature = hmacSha256Sign(
		stableSerialize(canonicalTokens),
		signingSecret,
	);

	return {
		status,
		payload: {
			brandKitId: input.brandKitId,
			brandKitWriteLockHeld: true,
			lockedPalette: input.lockedPalette,
			lockedFonts: input.lockedFonts,
			usedColors: input.usedColors,
			usedFonts: input.usedFonts,
			explicitOverrideSlots: input.explicitOverrideSlots,
			tokenCompliancePct: 100,
			tokenAstDigest,
			lockSignature,
		},
	};
}
