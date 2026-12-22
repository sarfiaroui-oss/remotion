import {describe, expect, it} from 'bun:test';
import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {R09_FEATURE_REGISTRY} from '../../platform/feature_registry';
import {renderUnifiedStudioHtml} from '../../ui/studio/renderUnifiedStudioHtml';
import {R09UnifiedDatabase} from '../r09_unified_store';

describe('Foundation 80-PR Shared Layer', () => {
	it('applies all 19 SQLite migrations cleanly', () => {
		const migrationsDir = resolve(import.meta.dir, '../migrations');
		const sqlFiles = readdirSync(migrationsDir).filter((f) =>
			f.endsWith('.sql'),
		);
		expect(sqlFiles.length).toBe(19);

		const db = new R09UnifiedDatabase(':memory:');
		try {
			expect(
				db.db.query('SELECT count(*) AS n FROM remotion_work').get(),
			).toEqual({n: 0});
		} finally {
			db.close();
		}
	});

	it('registers all 80 R09 features cleanly in feature_registry and studio shell', () => {
		expect(R09_FEATURE_REGISTRY.length).toBe(80);
		const ids = new Set(R09_FEATURE_REGISTRY.map((f) => f.featureId));
		expect(ids.size).toBe(80);
		const html = renderUnifiedStudioHtml();
		expect(html).toContain('R09-F01');
		expect(html).toContain('R09-F80');
	});
});
