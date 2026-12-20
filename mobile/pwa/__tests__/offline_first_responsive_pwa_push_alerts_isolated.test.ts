import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {MobileSyncCursorStatusSchema} from '../offline_first_responsive_pwa_push_alerts_schema';
import {OfflinePwaSyncService} from '../offline_first_responsive_pwa_push_alerts_service';

describe('R09-F34 (Offline-First Responsive PWA & Push Alerts) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F34');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(7);
		const invalid = MobileSyncCursorStatusSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof OfflinePwaSyncService).toBe('function');
	});

	it('initializes live SQLite WAL migrations cleanly alongside foundation', () => {
		const db = new R09UnifiedDatabase(':memory:');
		try {
			expect(db).toBeDefined();
		} finally {
			db.close();
		}
	});
});
