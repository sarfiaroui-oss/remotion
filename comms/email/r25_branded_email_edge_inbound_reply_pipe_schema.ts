import {z} from 'zod';

export const R09F26_FEATURE_ID = 'R09-F26';

export const R09F26_EVENT_TYPE =
	'com.atelier.r09.r25_branded_email_edge_inbound_reply_pipe.v1';

export const EmailDeliveryStatusSchema = z.enum([
	'ENQUEUED',
	'DELIVERED',
	'BOUNCED',
	'REPLIED',
]);

export const CreateEmailDeliveryInputSchema = z.object({
	fromAddress: z.string().email(),
	toAddress: z.string().email(),
	replyDomain: z
		.string()
		.regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Invalid reply domain'),
	subject: z.string().min(1).max(160),
	bodyText: z.string().min(1).max(16000),
	dkimSelector: z.string().min(1).max(60).default('remotion1'),
	mtaStsMode: z.enum(['enforce', 'testing']).default('enforce'),
	simulateRelayOutage: z.boolean().optional(),
});

export const UpdateEmailDeliveryInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: EmailDeliveryStatusSchema.optional(),
});

export type EmailDeliveryStatus = z.infer<typeof EmailDeliveryStatusSchema>;

export type CreateEmailDeliveryInput = z.infer<
	typeof CreateEmailDeliveryInputSchema
>;

export type UpdateEmailDeliveryInput = z.infer<
	typeof UpdateEmailDeliveryInputSchema
>;

export type EmailDeliveryPayload = {
	fromAddress: string;
	toAddress: string;
	replyDomain: string;
	subject: string;
	bodyText: string;
	dkimSelector: string;
	mtaStsMode: 'enforce' | 'testing';
	signedReplyTo: string;
	replyToken: string;
	dkimBodyHashSha256: string;
	degraded: boolean;
	fallbackMode: 'local_smtp_dead_letter_queue' | null;
	circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
};
