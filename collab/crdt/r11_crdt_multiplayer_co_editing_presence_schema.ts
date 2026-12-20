import {z} from 'zod';

export const R09F22_EVENT_TYPE =
	'com.atelier.r09.r11_crdt_multiplayer_co_editing_presence.v1' as const;

export const CrdtDeltaOperationSchema = z.object({
	clientId: z.string().min(1).max(64),
	lamportClock: z.number().int().min(1),
	fieldPath: z.string().min(1).max(120),
	value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
});

export const CreateCrdtSnapshotInputSchema = z.object({
	documentId: z.string().min(1).max(120),
	activeEditors: z.array(z.string().min(1).max(80)).min(1).max(50),
	operations: z.array(CrdtDeltaOperationSchema).min(1).max(200),
	simulateWsOutage: z.boolean().optional(),
});

export const UpdateCrdtSnapshotInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	appendOperations: z
		.array(CrdtDeltaOperationSchema)
		.min(1)
		.max(200)
		.optional(),
	status: z.enum(['SYNCED', 'COMPACTED', 'FROZEN']).optional(),
});

export type CrdtDeltaOperation = z.infer<typeof CrdtDeltaOperationSchema>;

export type CrdtSnapshotPayload = {
	documentId: string;
	activeEditors: string[];
	stateVector: Record<string, number>;
	resolvedFields: Record<
		string,
		{
			value: string | number | boolean | null;
			lamportClock: number;
			clientId: string;
		}
	>;
	operationCount: number;
	compactedDigestSha256: string;
	degraded: boolean;
	fallbackMode: string | null;
	syncedAt: string;
};
