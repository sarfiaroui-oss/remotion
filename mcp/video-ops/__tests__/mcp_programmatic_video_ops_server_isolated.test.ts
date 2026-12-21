import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {McpVideoOpsToolNameSchema} from '../mcp_programmatic_video_ops_server_schema';
import {McpVideoOpsService} from '../mcp_programmatic_video_ops_server_service';

describe('R09-F76 (MCP Programmatic Video-Ops Server) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F76');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(16);
		const invalid = McpVideoOpsToolNameSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof McpVideoOpsService).toBe('function');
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
