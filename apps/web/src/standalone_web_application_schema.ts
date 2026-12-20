import {z} from 'zod';

export const R09F38_EVENT_TYPE =
	'com.atelier.r09.standalone_web_application.v1' as const;

export const R09F38_FEATURE_ID = 'R09-F38' as const;

export const R09F38_RATE_LIMIT_KEY = 'f38' as const;

export const WEB_VITALS_LCP_SLA_MS = 1200;
export const WEB_VITALS_CLS_SLA_SCORE = 0.05;
export const WEB_VITALS_INP_SLA_MS = 100;

export const STANDALONE_DEGRADED_BANNER =
	'STANDALONE_L1_MODE_SIBLINGS_OFFLINE' as const;

export const WebWorkspaceRouteSchema = z.enum([
	'/studio',
	'/templates',
	'/renders',
	'/api-playground',
	'/billing',
]);
export type WebWorkspaceRoute = z.infer<typeof WebWorkspaceRouteSchema>;

export const WebWorkspaceTierSchema = z.enum([
	'FREE_OSS',
	'CLOUD_RENDER_PRO',
	'SCALE',
	'ENTERPRISE_GPU',
]);
export type WebWorkspaceTier = z.infer<typeof WebWorkspaceTierSchema>;

export const WebWorkspaceSsoProviderSchema = z.enum([
	'OIDC',
	'SAML',
	'PASSKEYS',
	'LOCAL',
]);
export type WebWorkspaceSsoProvider = z.infer<
	typeof WebWorkspaceSsoProviderSchema
>;

export const WebWorkspaceSessionStatusSchema = z.enum([
	'READY',
	'DEGRADED',
	'CLOSED',
]);
export type WebWorkspaceSessionStatus = z.infer<
	typeof WebWorkspaceSessionStatusSchema
>;

export const CreateWebWorkspaceSessionSchema = z.object({
	userId: z.string().min(2).max(128),
	activeRoute: WebWorkspaceRouteSchema.default('/studio'),
	tier: WebWorkspaceTierSchema.default('CLOUD_RENDER_PRO'),
	ssoProvider: WebWorkspaceSsoProviderSchema.default('OIDC'),
	lcpMs: z.number().nonnegative().max(30000).default(820),
	clsScore: z.number().nonnegative().max(1).default(0.02),
	inpMs: z.number().nonnegative().max(5000).default(45),
	wcagCriticalViolations: z.number().int().nonnegative().default(0),
	p5SiblingsOffline: z.boolean().default(false),
	prefs: z.record(z.string(), z.unknown()).default({}),
});
export type CreateWebWorkspaceSessionInput = z.infer<
	typeof CreateWebWorkspaceSessionSchema
>;

export const UpdateWebWorkspaceSessionSchema = z.object({
	expectedVersion: z.number().int().min(1),
	activeRoute: WebWorkspaceRouteSchema.optional(),
	tier: WebWorkspaceTierSchema.optional(),
	lcpMs: z.number().nonnegative().max(30000).optional(),
	clsScore: z.number().nonnegative().max(1).optional(),
	inpMs: z.number().nonnegative().max(5000).optional(),
	wcagCriticalViolations: z.number().int().nonnegative().optional(),
	p5SiblingsOffline: z.boolean().optional(),
	prefs: z.record(z.string(), z.unknown()).optional(),
	status: WebWorkspaceSessionStatusSchema.optional(),
});
export type UpdateWebWorkspaceSessionInput = z.infer<
	typeof UpdateWebWorkspaceSessionSchema
>;

export type WebWorkspaceSessionPayload = {
	userId: string;
	activeRoute: WebWorkspaceRoute;
	tier: WebWorkspaceTier;
	ssoProvider: WebWorkspaceSsoProvider;
	lcpMs: number;
	clsScore: number;
	inpMs: number;
	webVitalsSlaMet: boolean;
	wcagCriticalViolations: number;
	p5SiblingsOffline: boolean;
	standaloneOperable: boolean;
	degradedBanner: typeof STANDALONE_DEGRADED_BANNER | null;
	prefs: Record<string, unknown>;
	bootstrapSignature: string;
	sessionDigest: string;
};
