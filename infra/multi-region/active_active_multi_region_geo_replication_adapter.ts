import {
	assertSsrfSafeUrl,
	canonicalSha256,
	DomainHttpError,
	hmacSha256Sign,
	stableSerialize,
} from '../../core/database/r09_batch1_store';
import {
	type CreateMultiRegionShardInput,
	EU_COMPLIANT_REGIONS,
	type MultiRegionShardPayload,
} from './active_active_multi_region_geo_replication_schema';

const US_COMPLIANT_REGIONS = ['us-east-1', 'us-west-2'] as const;

export function assertResidencyCompliance(
	residencyPolicy: 'GLOBAL' | 'EU_ONLY' | 'US_ONLY',
	regions: readonly string[],
): void {
	if (residencyPolicy === 'EU_ONLY') {
		for (const region of regions) {
			if (!(EU_COMPLIANT_REGIONS as readonly string[]).includes(region)) {
				throw new DomainHttpError(
					400,
					'DATA_RESIDENCY_VIOLATION',
					`Region ${region} violates EU_ONLY data residency policy`,
				);
			}
		}
	}
	if (residencyPolicy === 'US_ONLY') {
		for (const region of regions) {
			if (!(US_COMPLIANT_REGIONS as readonly string[]).includes(region)) {
				throw new DomainHttpError(
					400,
					'DATA_RESIDENCY_VIOLATION',
					`Region ${region} violates US_ONLY data residency policy`,
				);
			}
		}
	}
}

export function buildMultiRegionShardPlan(
	tenantId: string,
	input: CreateMultiRegionShardInput,
	signingSecret: string,
): {status: 'ACTIVE' | 'FAILOVER_ACTIVE'; payload: MultiRegionShardPayload} {
	assertSsrfSafeUrl(input.replicaEndpointUrl);

	const uniqueReplicas = Array.from(new Set(input.replicaRegions));
	const allRegions = [input.homeRegion, ...uniqueReplicas];
	assertResidencyCompliance(input.residencyPolicy, allRegions);

	if (input.quorumWriteCount > allRegions.length) {
		throw new DomainHttpError(
			400,
			'INVALID_QUORUM_COUNT',
			`Quorum write count (${input.quorumWriteCount}) exceeds configured region count (${allRegions.length})`,
		);
	}

	const shardKey = `shard-${canonicalSha256({
		tenantId,
		homeRegion: input.homeRegion,
	}).slice(0, 16)}`;

	const activePrimaryRegion = input.simulatePrimaryOutage
		? (uniqueReplicas.find((r) => r !== input.homeRegion) ?? input.homeRegion)
		: input.homeRegion;
	const failoverMode: 'NONE' | 'SECONDARY_PROMOTED' =
		input.simulatePrimaryOutage ? 'SECONDARY_PROMOTED' : 'NONE';
	const status: 'ACTIVE' | 'FAILOVER_ACTIVE' = input.simulatePrimaryOutage
		? 'FAILOVER_ACTIVE'
		: 'ACTIVE';
	const ttfbSlaMet = input.edgeToRegionTtfbMs < 80;

	const canonicalRouting = {
		tenantId,
		shardKey,
		homeRegion: input.homeRegion,
		activePrimaryRegion,
		replicaRegions: uniqueReplicas,
		residencyPolicy: input.residencyPolicy,
		replicaEndpointUrl: input.replicaEndpointUrl,
		quorumWriteCount: input.quorumWriteCount,
	};
	const routingDigest = canonicalSha256(canonicalRouting);
	const routingSignature = hmacSha256Sign(
		stableSerialize(canonicalRouting),
		signingSecret,
	);

	return {
		status,
		payload: {
			shardKey,
			homeRegion: input.homeRegion,
			activePrimaryRegion,
			replicaRegions: uniqueReplicas,
			residencyPolicy: input.residencyPolicy,
			replicaEndpointUrl: input.replicaEndpointUrl,
			edgeToRegionTtfbMs: input.edgeToRegionTtfbMs,
			replicationLagMs: input.replicationLagMs,
			quorumWriteCount: input.quorumWriteCount,
			ttfbSlaMet,
			failoverMode,
			routingSignature,
			routingDigest,
		},
	};
}
