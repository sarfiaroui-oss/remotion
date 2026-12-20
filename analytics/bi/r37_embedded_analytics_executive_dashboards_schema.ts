import {z} from 'zod';

export const R09F23_EVENT_TYPE =
	'com.atelier.r09.r37_embedded_analytics_executive_dashboards.v1' as const;

export const CreateEmbeddedDashboardInputSchema = z.object({
	dashboardSlug: z.string().regex(/^[a-z0-9-]{2,80}$/),
	title: z.string().min(1).max(140),
	ttlSeconds: z.number().int().min(60).max(900).default(300),
	rlsFilters: z.record(z.string(), z.string()).default({}),
	scheduleCron: z.string().min(5).max(60).nullable().optional(),
	simulateBiOutage: z.boolean().optional(),
});

export const UpdateEmbeddedDashboardInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	ttlSeconds: z.number().int().min(60).max(900).optional(),
	status: z.enum(['ACTIVE', 'PAUSED', 'REVOKED']).optional(),
});

export type EmbeddedDashboardPayload = {
	dashboardSlug: string;
	title: string;
	ttlSeconds: number;
	rlsFilters: Record<string, string>;
	scheduleCron: string | null;
	embedJwtRs256: string;
	embedJwtVerified: boolean;
	publicKeyFingerprintSha256: string;
	expiresAt: string;
	degraded: boolean;
	fallbackMode: string | null;
	mintedAt: string;
};
