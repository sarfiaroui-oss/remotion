import {z} from 'zod';

export const ALLOWED_REGIONS = [
	'us-east-1',
	'us-west-2',
	'eu-central-1',
	'eu-west-1',
	'ap-south-1',
	'ap-northeast-1',
] as const;

export const EU_COMPLIANT_REGIONS = ['eu-central-1', 'eu-west-1'] as const;

export const CreateMultiRegionShardSchema = z.object({
	homeRegion: z.enum(ALLOWED_REGIONS),
	replicaRegions: z.array(z.enum(ALLOWED_REGIONS)).min(1).max(5),
	residencyPolicy: z.enum(['GLOBAL', 'EU_ONLY', 'US_ONLY']).default('GLOBAL'),
	replicaEndpointUrl: z.string().url(),
	edgeToRegionTtfbMs: z.number().nonnegative().max(10000).default(42),
	replicationLagMs: z.number().nonnegative().max(60000).default(120),
	quorumWriteCount: z.number().int().min(1).max(5).default(2),
	simulatePrimaryOutage: z.boolean().default(false),
});

export type CreateMultiRegionShardInput = z.infer<
	typeof CreateMultiRegionShardSchema
>;

export const UpdateMultiRegionShardSchema = z.object({
	expectedVersion: z.number().int().min(1),
	homeRegion: z.enum(ALLOWED_REGIONS).optional(),
	replicaRegions: z.array(z.enum(ALLOWED_REGIONS)).min(1).max(5).optional(),
	replicaEndpointUrl: z.string().url().optional(),
	edgeToRegionTtfbMs: z.number().nonnegative().max(10000).optional(),
	replicationLagMs: z.number().nonnegative().max(60000).optional(),
	quorumWriteCount: z.number().int().min(1).max(5).optional(),
	simulatePrimaryOutage: z.boolean().optional(),
	status: z.enum(['ACTIVE', 'FAILOVER_ACTIVE', 'DRAINING']).optional(),
});

export type UpdateMultiRegionShardInput = z.infer<
	typeof UpdateMultiRegionShardSchema
>;

export type MultiRegionShardPayload = {
	shardKey: string;
	homeRegion: string;
	activePrimaryRegion: string;
	replicaRegions: string[];
	residencyPolicy: 'GLOBAL' | 'EU_ONLY' | 'US_ONLY';
	replicaEndpointUrl: string;
	edgeToRegionTtfbMs: number;
	replicationLagMs: number;
	quorumWriteCount: number;
	ttfbSlaMet: boolean;
	failoverMode: 'NONE' | 'SECONDARY_PROMOTED';
	routingSignature: string;
	routingDigest: string;
};
