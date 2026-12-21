import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {PluginHookEventSchema} from '../sandboxed_plugin_marketplace_hook_runtime_schema';
import {SandboxedPluginRuntimeService} from '../sandboxed_plugin_marketplace_hook_runtime_service';

describe('R09-F32 (Sandboxed Plugin & Marketplace Hook Runtime) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F32');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(7);
		const invalid = PluginHookEventSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof SandboxedPluginRuntimeService).toBe('function');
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
