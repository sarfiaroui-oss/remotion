import {z} from 'zod';
import {createNoStoreJsonResponse as json} from '../../core/auth/remotion_auth_guard';
import {
	canonicalSha256,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {R09Batch3EntityRepository} from '../../core/database/r09_batch3_store';
import {compileFeatureArtifact} from '../../core/platform/artifact_compiler';
import {defineDomain, fail} from '../../core/platform/domain';
import {review} from '../../core/platform/workflow-review';
import {
	authorize,
	invoke,
} from './typed_mcp_server_tool_schema_contract_adapter';
import {
	contracts,
	contractHash,
	journal,
	highRisk,
	McpToolArgSchema,
	sample,
	toolName,
	type Invocation,
} from './typed_mcp_server_tool_schema_contract_schema';
const rpc = z.strictObject({
	jsonrpc: z.literal('2.0'),
	id: z.union([z.string().min(1).max(100), z.int()]).optional(),
	method: z.string(),
	params: z.unknown().optional(),
});
export default defineDomain<Invocation>({
	event: 'com.atelier.r09.typed_mcp_server_tool_schema_contract.v1',
	repo: (s) =>
		new R09Batch3EntityRepository<Invocation>(
			s,
			'remotion_mcp_tool_invocations_f12',
		),
	schema: journal,
	create(c, data) {
		const call = McpToolArgSchema.parse(data);
		const auth = authorize(c, call);
		const payload: Invocation = {
			...auth,
			call,
			subject: c.actor,
			review: null,
			result: null,
			failure: null,
		};
		if (highRisk(call.toolName))
			return {payload, status: 'PENDING_APPROVAL', lane: null};
		if (
			call.toolName === 'studio.health' ||
			call.toolName === 'template.compile' ||
			call.toolName === 'inspect'
		) {
			let value = stableSerialize({contractHash, available: contracts.length});
			if (call.toolName !== 'studio.health') {
				const templateId = z.uuid().parse(call.arguments.templateId);
				const draft = c.store.db
					.query<{feature_id: string; payload_json: string}, string[]>(
						'SELECT feature_id,payload_json FROM remotion_drafts WHERE tenant_id=? AND id=? AND deleted_at IS NULL',
					)
					.get(c.tenant, templateId);
				if (!draft) fail(404, 'TEMPLATE_NOT_FOUND');
				value =
					call.toolName === 'inspect'
						? draft.payload_json
						: compileFeatureArtifact(
								draft.feature_id,
								templateId,
								c.tenant,
								JSON.parse(draft.payload_json),
							).contentText;
			}
			payload.result = {
				kind: call.toolName,
				value,
				sha256: canonicalSha256(value),
			};
			return {payload, status: 'EXECUTED', lane: null};
		}
		return {payload, status: 'AUTHORIZED', lane: 'r38'};
	},
	edit(c, row, data) {
		if (row.status !== 'PENDING_APPROVAL') fail(409, 'INVALID_TRANSITION');

		if (row.payload.expires <= Date.now() / 1000)
			fail(403, 'CAPABILITY_EXPIRED');
		const result = review(c, row.payload.subject, row.payload.digest, data),
			yes = result.allowed;
		return {
			payload: {...row.payload, review: result},
			status: yes ? 'AUTHORIZED' : 'REJECTED',
			lane: yes ? 'r38' : null,
		};
	},
	archive(c, row) {
		if (
			['PENDING_APPROVAL', 'AUTHORIZED'].includes(row.status) &&
			row.payload.expires > Date.now() / 1000
		)
			fail(409, 'ACTIVE_INVOCATION');
	},
	perform: invoke,
	exhausted: (r, failure) => ({
		status: 'FAILED',
		lane: null,
		payload: {...r.payload, failure},
	}),
	async protocol(c, data, create) {
		const req = rpc.safeParse(data);
		const error = (id: string | number | null, code: number, message: string) =>
			json(200, {jsonrpc: '2.0', id, error: {code, message}});
		if (!req.success) return error(null, -32600, 'Invalid Request');
		const {id, method, params} = req.data;
		if (method === 'notifications/initialized' && id === undefined)
			return new Response(null, {
				status: 202,
				headers: {'Cache-Control': 'no-store'},
			});
		if (id === undefined) return error(null, -32600, 'Missing request id');
		const ok = (result: unknown) => json(200, {jsonrpc: '2.0', id, result});
		if (method === 'initialize')
			return ok({
				protocolVersion: '2025-06-18',
				capabilities: {tools: {listChanged: false}},
				serverInfo: {name: 'remotion', version: '1.0.0'},
			});
		if (method === 'ping') return ok({});
		if (method === 'tools/list') return ok({tools: contracts});
		if (method !== 'tools/call') return error(id, -32601, 'Method not found');
		const args = z
			.strictObject({
				name: toolName,
				arguments: z.record(z.string(), z.unknown()).default({}),
			})
			.safeParse(params);
		if (!args.success) return error(id, -32602, 'Invalid params');
		const parsed = McpToolArgSchema.safeParse({
			schemaVersion: 'v1',
			toolName: args.data.name,
			arguments: args.data.arguments,
		});
		if (!parsed.success) return error(id, -32602, 'Invalid params');
		const receipt = create(parsed.data);
		return ok({
			content: [{type: 'text', text: JSON.stringify(await receipt.json())}],
		});
	},
	ui: {
		browser: 'api/mcp/domain.e2e.ts',
		sample,
		credential: 'R22',
		description:
			'Use a short-lived R22 capability bound to the exact request. Publishing and deletion require a different operator. Inspect the invocation before deciding.',
		actions: {Approve: {decision: 'approve'}, Reject: {decision: 'reject'}},
	},
});
