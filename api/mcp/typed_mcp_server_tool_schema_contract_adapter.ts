import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	type R09Batch3Database,
	R09Batch3EntityRepository,
} from '../../core/database/r09_batch3_store';
import type {McpToolInvocationPayload} from './typed_mcp_server_tool_schema_contract_schema';

export class McpToolGatewayAdapter {
	private readonly repo: R09Batch3EntityRepository<McpToolInvocationPayload>;

	constructor(store: R09Batch3Database) {
		this.repo = new R09Batch3EntityRepository<McpToolInvocationPayload>(
			store,
			'remotion_mcp_tool_invocations_f12',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<McpToolInvocationPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<McpToolInvocationPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<McpToolInvocationPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: McpToolInvocationPayload;
	}): EntityRecord<McpToolInvocationPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: McpToolInvocationPayload;
	}): EntityRecord<McpToolInvocationPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<McpToolInvocationPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
