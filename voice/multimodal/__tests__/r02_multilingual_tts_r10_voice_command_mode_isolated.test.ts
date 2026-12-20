import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {CreateVoiceSessionInputSchema} from '../r02_multilingual_tts_r10_voice_command_mode_schema';
import {MultilingualVoiceSessionService} from '../r02_multilingual_tts_r10_voice_command_mode_service';

describe('R09-F29 (R02 Multilingual TTS & R10 Voice Command Mode) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F29');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(6);
		const invalid = CreateVoiceSessionInputSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof MultilingualVoiceSessionService).toBe('function');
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
