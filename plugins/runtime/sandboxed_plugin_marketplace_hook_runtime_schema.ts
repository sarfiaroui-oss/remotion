import {z} from 'zod';

export const R09F32_FEATURE_ID = 'R09-F32';
export const R09F32_EVENT_TYPE =
	'com.atelier.r09.sandboxed_plugin_marketplace_hook_runtime.v1';

export const PluginHookEventSchema = z.enum([
	'onRenderStart',
	'onRenderComplete',
	'onAssetIngest',
]);
export type PluginHookEvent = z.infer<typeof PluginHookEventSchema>;

export const PluginHookStatusSchema = z.enum([
	'INSTALLED',
	'DISABLED',
	'REVOKED',
]);
export type PluginHookStatus = z.infer<typeof PluginHookStatusSchema>;

export const FORBIDDEN_PLUGIN_CAPABILITIES = [
	'fs:write_root',
	'net:unrestricted',
	'process:exec',
] as const;

export const CreatePluginHookInputSchema = z.object({
	pluginId: z
		.string()
		.min(1)
		.max(80)
		.regex(/^[a-z0-9._-]+$/),
	version: z.string().regex(/^\d+\.\d+\.\d+$/),
	hookEvent: PluginHookEventSchema,
	capabilities: z.array(z.string().min(1)).min(1).max(20),
	maxMemoryMb: z.number().int().min(16).max(512).default(128),
	estimatedColdStartMs: z.number().positive(),
	simulateSandboxFailure: z.boolean().optional(),
});
export type CreatePluginHookInput = z.infer<typeof CreatePluginHookInputSchema>;

export const UpdatePluginHookInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: PluginHookStatusSchema.optional(),
});
export type UpdatePluginHookInput = z.infer<typeof UpdatePluginHookInputSchema>;

export type PluginHookPayload = {
	pluginId: string;
	version: string;
	hookEvent: PluginHookEvent;
	capabilities: string[];
	maxMemoryMb: number;
	estimatedColdStartMs: number;
	coldStartSlaMet: boolean;
	manifestDigestSha256: string;
	hookSignatureHmacSha256: string;
	degraded: boolean;
	fallbackMode: 'plugin_bypass_noop' | null;
};

export type PluginHookRequestContext = {
	tenantId: string;
	actorId: string;
};
