import {z} from 'zod';

export const R09F17_EVENT_TYPE =
	'com.atelier.r09.postgres_object_store_partitioning_backup.v1' as const;

export const PartitionCatalogStatusSchema = z.enum([
	'ACTIVE',
	'ARCHIVED',
	'RESTORING',
]);

export type PartitionCatalogStatus = z.infer<
	typeof PartitionCatalogStatusSchema
>;

export const CreatePartitionCatalogInputSchema = z.object({
	tableName: z.string().trim().min(1).max(80),
	shardCount: z.number().int().min(4).max(256).default(32),
	timeRangeBucket: z
		.string()
		.regex(/^\d{4}-\d{2}$/, 'timeRangeBucket must match YYYY-MM'),
	retentionDays: z.number().int().min(7).max(3650).default(90),
	backupChecksumSha256: z
		.string()
		.regex(
			/^[a-f0-9]{64}$/i,
			'backupChecksumSha256 must be a 64-character hex SHA-256 digest',
		),
	objectStoreBucket: z.string().trim().min(3).max(120),
	pitrEnabled: z.boolean().default(true),
	simulateObjectStoreOutage: z.boolean().optional(),
});

export type CreatePartitionCatalogInput = z.infer<
	typeof CreatePartitionCatalogInputSchema
>;

export const UpdatePartitionCatalogInputSchema = z.object({
	expectedVersion: z.number().int().min(1),
	status: PartitionCatalogStatusSchema.optional(),
	retentionDays: z.number().int().min(7).max(3650).optional(),
});

export type UpdatePartitionCatalogInput = z.infer<
	typeof UpdatePartitionCatalogInputSchema
>;

export type PartitionCatalogFallbackMode = 'local_wal_archive_queue' | null;

export type PartitionCatalogPayload = {
	tableName: string;
	shardCount: number;
	shardIndex: number;
	tenantHashHex: string;
	timeRangeBucket: string;
	partitionName: string;
	retentionDays: number;
	backupChecksumSha256: string;
	backupManifestSha256: string;
	objectStoreBucket: string;
	pitrEnabled: boolean;
	degraded: boolean;
	fallbackMode: PartitionCatalogFallbackMode;
};

export type StorageRequestContext = {
	tenantId: string;
	actorId: string;
	correlationId?: string;
};
