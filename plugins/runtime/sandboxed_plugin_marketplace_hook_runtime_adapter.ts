import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch7Database,
	R09Batch7EntityRepository,
} from '../../core/database/r09_batch7_store';
import type {PluginHookPayload} from './sandboxed_plugin_marketplace_hook_runtime_schema';

export const R09F32_TABLE_NAME = 'remotion_installed_extensions_f32' as const;

export class SandboxedPluginHookRepositoryAdapter {
	private readonly repo: R09Batch7EntityRepository<PluginHookPayload>;

	constructor(store: R09Batch7Database) {
		this.repo = new R09Batch7EntityRepository<PluginHookPayload>(
			store,
			R09F32_TABLE_NAME,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<PluginHookPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<PluginHookPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<PluginHookPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(tenantId: string, limit = 50): EntityRecord<PluginHookPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: PluginHookPayload;
	}): EntityRecord<PluginHookPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: PluginHookPayload;
	}): EntityRecord<PluginHookPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<PluginHookPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
