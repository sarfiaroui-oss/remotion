import {z} from 'zod';

export const R09F20_EVENT_TYPE =
	'com.atelier.r09.stripe_usage_metering_self_serve_billing.v1' as const;

export const CreateBillingEntitlementInputSchema = z.object({
	planTier: z.enum(['FREE', 'PRO', 'TEAM', 'ENTERPRISE']),
	billingPeriod: z.string().regex(/^\d{4}-\d{2}$/),
	includedRenderUnits: z.number().int().min(100).max(10_000_000),
	overageRateCentsPer1000: z.number().int().min(0).max(100_000).default(250),
	stripeEventPayload: z.string().min(2).max(8000).optional(),
	stripeSignatureHex: z
		.string()
		.regex(/^[a-f0-9]{64}$/i)
		.optional(),
	simulateStripeOutage: z.boolean().optional(),
});

export const UpdateBillingEntitlementInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	planTier: z.enum(['FREE', 'PRO', 'TEAM', 'ENTERPRISE']).optional(),
	includedRenderUnits: z.number().int().min(100).max(10_000_000).optional(),
	status: z.enum(['ACTIVE', 'PAST_DUE', 'SUSPENDED']).optional(),
});

export type CreateBillingEntitlementInput = z.infer<
	typeof CreateBillingEntitlementInputSchema
>;

export type BillingEntitlementPayload = {
	planTier: 'FREE' | 'PRO' | 'TEAM' | 'ENTERPRISE';
	billingPeriod: string;
	includedRenderUnits: number;
	consumedUnitsSnapshot: number;
	overageUnits: number;
	estimatedOverageCents: number;
	stripeSignatureVerified: boolean;
	entitlementDigestSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	calculatedAt: string;
};
