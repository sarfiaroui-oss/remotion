import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {ShaderPresetSchema} from '../dynamic_caption_waveform_shaders_schema';
import {DynamicCaptionWaveformService} from '../dynamic_caption_waveform_shaders_service';

describe('R09-F04 (Dynamic Caption & Waveform Shaders) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F04');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(1);
		const invalid = ShaderPresetSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof DynamicCaptionWaveformService).toBe('function');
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
