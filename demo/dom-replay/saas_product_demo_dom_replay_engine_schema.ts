import {z} from 'zod';

export const AriaLocatorStepSchema = z.object({
	stepId: z.string().min(1).max(64),
	action: z.enum([
		'navigate',
		'click',
		'fill',
		'hover',
		'scroll',
		'wait_for_visible',
	]),
	ariaRole: z.enum([
		'button',
		'link',
		'textbox',
		'combobox',
		'menuitem',
		'tab',
		'dialog',
		'heading',
		'region',
	]),
	accessibleName: z.string().min(1).max(160),
	fallbackTestId: z.string().min(1).max(128).optional(),
	narrationText: z.string().min(1).max(500),
	durationMs: z.number().int().min(200).max(30_000).default(2000),
	cameraZoom: z.number().min(1.0).max(3.5).default(1.25),
	panTargetX: z.number().min(0).max(1).default(0.5),
	panTargetY: z.number().min(0).max(1).default(0.5),
});

export const PiiRedactionPolicySchema = z.object({
	redactEmails: z.boolean().default(true),
	redactPhones: z.boolean().default(true),
	redactCreditCards: z.boolean().default(true),
	redactBearerTokens: z.boolean().default(true),
});

export const CreateDomReplayDemoInputSchema = z.object({
	demoTitle: z.string().min(3).max(128),
	targetAppUrl: z.string().url(),
	viewportWidth: z.number().int().min(360).max(3840).default(1920),
	viewportHeight: z.number().int().min(360).max(2160).default(1080),
	fps: z.number().int().min(24).max(60).default(60),
	springDamping: z.number().min(5).max(100).default(18),
	r02VoiceProfileId: z
		.string()
		.min(2)
		.max(64)
		.default('r02-en-product-narrator'),
	ciReleaseTag: z.string().min(1).max(64).default('main'),
	piiRedaction: PiiRedactionPolicySchema.default({
		redactEmails: true,
		redactPhones: true,
		redactCreditCards: true,
		redactBearerTokens: true,
	}),
	steps: z.array(AriaLocatorStepSchema).min(1).max(60),
	ephemeralSessionAuthHeader: z.string().min(4).max(2048).optional(),
});

export const UpdateDomReplayDemoInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: z
		.enum(['COMPILED', 'RECORDING', 'RENDERING', 'PUBLISHED', 'ARCHIVED'])
		.optional(),
	ciReleaseTag: z.string().min(1).max(64).optional(),
	springDamping: z.number().min(5).max(100).optional(),
	r02VoiceProfileId: z.string().min(2).max(64).optional(),
});

export type CreateDomReplayDemoInput = z.infer<
	typeof CreateDomReplayDemoInputSchema
>;
export type UpdateDomReplayDemoInput = z.infer<
	typeof UpdateDomReplayDemoInputSchema
>;

export type CameraKeyframe = {
	stepId: string;
	frameStart: number;
	frameEnd: number;
	zoom: number;
	panX: number;
	panY: number;
	ariaSelector: string;
	redactedNarration: string;
};

export type DomReplayDemoPayload = {
	demoTitle: string;
	targetAppUrl: string;
	viewportWidth: number;
	viewportHeight: number;
	fps: number;
	springDamping: number;
	r02VoiceProfileId: string;
	ciReleaseTag: string;
	piiRedaction: z.infer<typeof PiiRedactionPolicySchema>;
	redactionsAppliedCount: number;
	ariaResilienceScore: number;
	totalDurationFrames: number;
	cameraKeyframes: CameraKeyframe[];
	encryptedSessionAuth: {
		ivHex: string;
		tagHex: string;
		ciphertextHex: string;
	} | null;
	replayBundleHash: string;
	replayBundleSignature: string;
};
