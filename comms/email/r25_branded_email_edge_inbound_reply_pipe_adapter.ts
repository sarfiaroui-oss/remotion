import type {EntityRecord} from '../../core/database/r09_batch1_store';
import {
	R09Batch6Database,
	R09Batch6EntityRepository,
} from '../../core/database/r09_batch6_store';
import type {EmailDeliveryPayload} from './r25_branded_email_edge_inbound_reply_pipe_schema';

export class BrandedEmailEdgeRepositoryAdapter {
	private readonly repo: R09Batch6EntityRepository<EmailDeliveryPayload>;

	constructor(store: R09Batch6Database) {
		this.repo = new R09Batch6EntityRepository<EmailDeliveryPayload>(
			store,
			'remotion_comms_delivery_log_f26',
		);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<EmailDeliveryPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<EmailDeliveryPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(id: string): EntityRecord<EmailDeliveryPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<EmailDeliveryPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: EmailDeliveryPayload;
	}): EntityRecord<EmailDeliveryPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: EmailDeliveryPayload;
	}): EntityRecord<EmailDeliveryPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(tenantId: string, id: string): EntityRecord<EmailDeliveryPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
