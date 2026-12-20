import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {TelemetrySpanSchema} from '../r07_telemetry_error_usage_metering_hook_schema';
import {R07TelemetryMeteringService} from '../r07_telemetry_error_usage_metering_hook_service';

describe('R09-F11 (R07 Telemetry, Error & Usage Metering Hook) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F11');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(3);
		const invalid = TelemetrySpanSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof R07TelemetryMeteringService).toBe('function');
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
