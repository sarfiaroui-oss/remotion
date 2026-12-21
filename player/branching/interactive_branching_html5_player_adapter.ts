import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	type EntityRecord,
	hmacSha256Sign,
	validateAcyclicDag,
} from '../../core/database/r09_batch1_store';
import {
	type R09Batch11Database,
	R09Batch11EntityRepository,
} from '../../core/database/r09_batch11_store';
import type {
	CreateInteractiveBranchingPlayerInput,
	InteractiveBranchingPlayerPayload,
} from './interactive_branching_html5_player_schema';

export const INTERACTIVE_BRANCHING_PLAYERS_TABLE =
	'remotion_interactive_branching_players_f52' as const;
const MAX_BRANCHING_NODES = 64;

export function buildInteractiveBranchingManifest(
	tenantId: string,
	input: CreateInteractiveBranchingPlayerInput,
	signingSecret: string,
): {status: 'READY'; payload: InteractiveBranchingPlayerPayload} {
	const safePosterUrl = assertSsrfSafeUrl(
		input.mobileFallback.posterUrl,
	).toString();
	const safeWebhookUrl = input.webhookUrl
		? assertSsrfSafeUrl(input.webhookUrl).toString()
		: null;

	const topologicalOrder = validateAcyclicDag(
		input.nodes.map((node) => ({
			id: node.id,
			dependsOn: node.dependsOn,
		})),
		MAX_BRANCHING_NODES,
	);

	const nodeIds = new Set(input.nodes.map((node) => node.id));
	if (!nodeIds.has(input.entryNodeId)) {
		throw new DomainHttpError(
			400,
			'INVALID_ENTRY_NODE',
			`Entry node "${input.entryNodeId}" does not exist in nodes`,
		);
	}

	let overlayCount = 0;
	const normalizedNodes = input.nodes.map((node) => {
		for (const option of node.options) {
			if (option.targetNodeId && !nodeIds.has(option.targetNodeId)) {
				throw new DomainHttpError(
					400,
					'UNKNOWN_BRANCH_TARGET',
					`Option "${option.id}" on node "${node.id}" targets unknown node "${option.targetNodeId}"`,
				);
			}
		}

		const normalizedOverlays = node.overlays.map((overlay) => {
			overlayCount += 1;
			if (overlay.triggerAtMs + overlay.durationMs > node.durationMs) {
				throw new DomainHttpError(
					400,
					'OVERLAY_OUT_OF_BOUNDS',
					`Overlay "${overlay.id}" exceeds durationMs of node "${node.id}"`,
				);
			}
			const safeCtaUrl = overlay.ctaUrl
				? assertSsrfSafeUrl(overlay.ctaUrl).toString()
				: undefined;
			return safeCtaUrl ? {...overlay, ctaUrl: safeCtaUrl} : overlay;
		});

		return {
			...node,
			overlays: normalizedOverlays,
		};
	});

	const mobileFallback = {
		posterUrl: safePosterUrl,
		mutedAutoplayFallback: true as const,
		prefersReducedMotionPoster: input.mobileFallback.prefersReducedMotionPoster,
	};

	const canonicalManifest = {
		tenantId,
		title: input.title,
		compositionId: input.compositionId,
		entryNodeId: input.entryNodeId,
		nodes: normalizedNodes,
		topologicalOrder,
		telemetryPolicy: input.telemetryPolicy,
		mobileFallback,
		webhookUrl: safeWebhookUrl,
	};

	const playerManifestHash = canonicalSha256(canonicalManifest);
	const playerManifestSignature = hmacSha256Sign(
		playerManifestHash,
		signingSecret,
	);

	return {
		status: 'READY',
		payload: {
			title: input.title,
			compositionId: input.compositionId,
			entryNodeId: input.entryNodeId,
			nodes: normalizedNodes,
			topologicalOrder,
			nodeCount: normalizedNodes.length,
			overlayCount,
			telemetryPolicy: input.telemetryPolicy,
			mobileFallback,
			webhookUrl: safeWebhookUrl,
			playerManifestHash,
			playerManifestSignature,
		},
	};
}

export class InteractiveBranchingPlayerAdapter {
	private readonly repo: R09Batch11EntityRepository<InteractiveBranchingPlayerPayload>;

	constructor(store: R09Batch11Database) {
		this.repo =
			new R09Batch11EntityRepository<InteractiveBranchingPlayerPayload>(
				store,
				INTERACTIVE_BRANCHING_PLAYERS_TABLE,
			);
	}

	findByIdempotencyKey(
		tenantId: string,
		idempotencyKey: string,
	): EntityRecord<InteractiveBranchingPlayerPayload> | null {
		return this.repo.findByIdempotencyKey(tenantId, idempotencyKey);
	}

	getActiveById(
		tenantId: string,
		id: string,
	): EntityRecord<InteractiveBranchingPlayerPayload> | null {
		return this.repo.getActiveById(tenantId, id);
	}

	getRawById(
		id: string,
	): EntityRecord<InteractiveBranchingPlayerPayload> | null {
		return this.repo.getRawById(id);
	}

	listActive(
		tenantId: string,
		limit = 50,
	): EntityRecord<InteractiveBranchingPlayerPayload>[] {
		return this.repo.listActive(tenantId, limit);
	}

	insert(input: {
		id: string;
		tenantId: string;
		idempotencyKey: string;
		status: string;
		payload: InteractiveBranchingPlayerPayload;
	}): EntityRecord<InteractiveBranchingPlayerPayload> {
		return this.repo.insert(input);
	}

	updateWithOptimisticLock(input: {
		id: string;
		tenantId: string;
		expectedVersion: number;
		status: string;
		payload: InteractiveBranchingPlayerPayload;
	}): EntityRecord<InteractiveBranchingPlayerPayload> {
		return this.repo.updateWithOptimisticLock(input);
	}

	softDelete(
		tenantId: string,
		id: string,
	): EntityRecord<InteractiveBranchingPlayerPayload> {
		return this.repo.softDelete(tenantId, id);
	}
}
