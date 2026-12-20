import {type EntityRecord} from '../../../core/database/r09_batch1_store';
import {
	type R09Batch8Database,
	R09Batch8EntityRepository,
} from '../../../core/database/r09_batch8_store';
import {type WebWorkspaceSessionPayload} from './standalone_web_application_schema';

export const WEB_WORKSPACE_SESSIONS_TABLE =
	'remotion_web_workspace_sessions_f38' as const;

export class StandaloneWebAppAdapter {
	private readonly repository: R09Batch8EntityRepository<WebWorkspaceSessionPayload>;

	constructor(store: R09Batch8Database) {
		this.repository = new R09Batch8EntityRepository<WebWorkspaceSessionPayload>(
			store,
			WEB_WORKSPACE_SESSIONS_TABLE,
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<WebWorkspaceSessionPayload> | null {
		return this.repository.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<WebWorkspaceSessionPayload> | null {
		return this.repository.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<WebWorkspaceSessionPayload> | null {
		return this.repository.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<WebWorkspaceSessionPayload>[] {
		return this.repository.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: WebWorkspaceSessionPayload;
	}): EntityRecord<WebWorkspaceSessionPayload> {
		return this.repository.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: WebWorkspaceSessionPayload;
	}): EntityRecord<WebWorkspaceSessionPayload> {
		return this.repository.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<WebWorkspaceSessionPayload> {
		return this.repository.softDelete(tenantId, id);
	}
}
