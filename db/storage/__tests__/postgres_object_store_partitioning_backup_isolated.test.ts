import {expect, test} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {PartitionCatalogStatusSchema} from '../postgres_object_store_partitioning_backup_schema';
test('registry, empty schema rejection and executable domain', () => {
	const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F17');
	expect(reg?.batch).toBe(4);
	expect(typeof reg?.domain?.().handle).toBe('function');
	expect(PartitionCatalogStatusSchema.safeParse({}).success).toBe(false);
});
test('migrates the feature database', () => {
	const s = new R09UnifiedDatabase();
	try {
		expect(s.db.query('PRAGMA integrity_check').get()).toEqual({
			integrity_check: 'ok',
		});
	} finally {
		s.close();
	}
});
import {
	input,
	sample,
	range,
	shard,
} from '../postgres_object_store_partitioning_backup_schema';
test('shard spread, calendar, byte windows, frame identity and TTL bounds', () => {
	const counts = Array(32).fill(0);
	for (let i = 0; i < 8192; i++) counts[shard('tenant-' + i, 32)]++;
	expect(Math.min(...counts)).toBeGreaterThan(190);
	expect(Math.max(...counts)).toBeLessThan(340);
	expect(range(4, 2, 6)).toEqual({start: 4, end: 6});
	expect(() => range(-1, 2, 3)).toThrow();
	expect(() => range(1, 2, 2)).toThrow();
	for (const patch of [
		{timeRangeBucket: '2026-13'},
		{tableName: 't;drop'},
		{cacheTtlSeconds: 3601},
		{frameHashes: ['x']},
		{shardCount: 0},
	])
		expect(input.safeParse({...sample, ...patch}).success).toBe(false);
});
