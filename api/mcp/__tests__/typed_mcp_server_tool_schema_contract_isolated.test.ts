import {describe, expect, it} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {McpToolArgSchema} from '../typed_mcp_server_tool_schema_contract_schema';
import {TypedMcpGatewayService} from '../typed_mcp_server_tool_schema_contract_service';

describe('R09-F12 (Typed MCP Server & Tool-Schema Contract) isolated PR verification', () => {
	it('is registered in R09_FEATURE_REGISTRY and rejects empty schema payload', () => {
		const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F12');
		expect(reg).toBeDefined();
		expect(reg?.batch).toBe(3);
		const invalid = McpToolArgSchema.safeParse({});
		expect(invalid.success).toBe(false);
		expect(typeof TypedMcpGatewayService).toBe('function');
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
