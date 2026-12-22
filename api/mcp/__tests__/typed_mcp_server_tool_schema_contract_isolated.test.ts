import {expect, test} from 'bun:test';
import {R09UnifiedDatabase} from '../../../core/database/r09_unified_store';
import {R09_FEATURE_REGISTRY} from '../../../core/platform/feature_registry';
import {McpToolArgSchema} from '../typed_mcp_server_tool_schema_contract_schema';
test('registry, empty schema rejection and executable domain', () => {
	const reg = R09_FEATURE_REGISTRY.find((f) => f.featureId === 'R09-F12');
	expect(reg?.batch).toBe(3);
	expect(typeof reg?.domain?.().handle).toBe('function');
	expect(McpToolArgSchema.safeParse({}).success).toBe(false);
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
	sample,
	contracts,
} from '../typed_mcp_server_tool_schema_contract_schema';
test('a complete invocation is required but a declared zero-argument tool is legal', () => {
	expect(McpToolArgSchema.safeParse(sample).success).toBe(true);
	expect(contracts).toHaveLength(14);
	for (const patch of [
		{toolName: undefined},
		{toolName: 'render.start'},
		{toolName: 'unknown'},
		{arguments: {tenant: 'x'}},
		{requiredApprovalRole: 'none'},
		{scopedR22TokenValid: true},
		{schemaVersion: 'v2'},
	])
		expect(McpToolArgSchema.safeParse({...sample, ...patch}).success).toBe(
			false,
		);
});
