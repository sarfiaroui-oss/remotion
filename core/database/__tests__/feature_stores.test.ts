import {afterAll, beforeAll, describe, expect, it} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
	DomainHttpError,
	withFeatureTenant,
	type EntityRecord,
} from '../r09_batch1_store';
import {R09EntityRepository} from '../r09_batch1_store';
import {R09Batch2EntityRepository} from '../r09_batch2_store';
import {R09Batch3EntityRepository} from '../r09_batch3_store';
import {R09Batch4EntityRepository} from '../r09_batch4_store';
import {R09Batch5EntityRepository} from '../r09_batch5_store';
import {R09Batch6EntityRepository} from '../r09_batch6_store';
import {R09Batch7EntityRepository} from '../r09_batch7_store';
import {R09Batch8EntityRepository} from '../r09_batch8_store';
import {R09Batch9EntityRepository} from '../r09_batch9_store';
import {R09Batch10EntityRepository} from '../r09_batch10_store';
import {R09Batch11EntityRepository} from '../r09_batch11_store';
import {R09Batch12EntityRepository} from '../r09_batch12_store';
import {R09Batch13EntityRepository} from '../r09_batch13_store';
import {R09Batch14EntityRepository} from '../r09_batch14_store';
import {R09Batch15EntityRepository} from '../r09_batch15_store';
import {R09Batch16EntityRepository} from '../r09_batch16_store';
import {R09UnifiedDatabase} from '../r09_unified_store';

type Payload = {title: string; frames: number};
const tables = [
	...(
		[
			'remotion_core_f01_state_f01',
			'remotion_core_f02_state_f02',
			'remotion_core_f03_state_f03',
			'remotion_core_f04_state_f04',
			'remotion_core_f05_state_f05',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_core_f06_state_f06',
			'remotion_core_f07_state_f07',
			'remotion_core_f08_state_f08',
			'remotion_reliability_incidents_f09',
			'remotion_ai_routing_traces_f10',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch2EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_telemetry_slo_windows_f11',
			'remotion_mcp_tool_invocations_f12',
			'remotion_cloudevents_outbox_f13',
			'remotion_search_sync_checkpoints_f14',
			'remotion_ci_quality_snapshots_f15',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch3EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_api_key_grants_f16',
			'remotion_storage_partition_catalog_f17',
			'remotion_security_audit_ledger_f18',
			'remotion_onboarding_progress_f19',
			'remotion_billing_entitlements_f20',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch4EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_perf_benchmark_runs_f21',
			'remotion_collab_crdt_snapshots_f22',
			'remotion_report_schedules_f23',
			'remotion_document_export_jobs_f24',
			'remotion_experiment_assignments_f25',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch5EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_comms_delivery_log_f26',
			'remotion_enterprise_scim_sync_f27',
			'remotion_graph_sync_entities_f28',
			'remotion_audio_media_sessions_f29',
			'remotion_ocr_extraction_jobs_f30',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch6EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_deployment_release_meta_f31',
			'remotion_installed_extensions_f32',
			'remotion_i18n_override_bundles_f33',
			'remotion_mobile_sync_cursors_f34',
			'remotion_autonomous_agent_runs_f35',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch7EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_regional_shard_directory_f36',
			'remotion_ecosystem_federation_links_f37',
			'remotion_web_workspace_sessions_f38',
			'remotion_desktop_sync_state_f39',
			'remotion_platform_integration_bindings_f40',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch8EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_wgsl_shader_pipelines_f41',
			'remotion_frame_delta_merkle_cache_f42',
			'remotion_webcodecs_browser_exports_f43',
			'remotion_lambda_gpu_edge_routes_f44',
			'remotion_ssim_regression_gates_f45',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch9EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_kinetic_caption_tracks_f46',
			'remotion_broll_alpha_bridges_f47',
			'remotion_slide_deck_compilations_f48',
			'remotion_live_stream_renderers_f49',
			'remotion_brand_token_locks_f50',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch10EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'remotion_crm_personalization_farms_f51',
			'remotion_interactive_branching_players_f52',
			'remotion_responsive_autolayout_specs_f53',
			'remotion_dom_replay_demos_f54',
			'remotion_sql_bi_chart_stories_f55',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch11EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'r09_f56_c2pa_provenance_manifests',
			'r09_f57_locale_safe_area_engines',
			'r09_f58_beat_stem_motion_drivers',
			'r09_f59_mogrt_next_bridges',
			'r09_f60_chromium_multiplexer_pools',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch12EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'r09_f61_turntable_3d',
			'r09_f62_prompt_tsx_compiler',
			'r09_f63_spot_cost_scheduler',
			'r09_f64_ab_creative_matrix',
			'r09_f65_hdr10_prores_pipe',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch13EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'r09_f66_figma_lottie_tsx',
			'r09_f67_zero_pii_enclave',
			'r09_f68_wcag_captions_ad',
			'r09_f69_frame_review_portal',
			'r09_f70_podcast_clip_factory',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch14EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'r09_f71_asset_prefetch_proxy',
			'r09_f72_ecommerce_feed_ads',
			'r09_f73_optical_flow_blur',
			'r09_f74_tsx_ast_guard',
			'r09_f75_per_frame_metering',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch15EntityRepository<Payload>(store, table),
	})),
	...(
		[
			'r09_f76_mcp_video_ops',
			'r09_f77_sovereign_appliance',
			'r09_f78_atelier_template_store',
			'r09_f79_open_weight_economics',
			'r09_f80_autonomous_nl_video',
		] as const
	).map((table) => ({
		table,
		create: (store: R09UnifiedDatabase) =>
			new R09Batch16EntityRepository<Payload>(store, table),
	})),
];
function requireError(run: () => unknown, status: number[]) {
	try {
		run();
	} catch (error) {
		expect(error).toBeInstanceOf(DomainHttpError);
		expect(status).toContain((error as DomainHttpError).status);
		return;
	}
	throw Error('Expected a rejected operation');
}

describe('all 80 feature repositories across two SQLite connections', () => {
	let dir: string, writer: R09UnifiedDatabase, reader: R09UnifiedDatabase;
	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), 'r09-stores-'));
		const file = join(dir, 'storage.db');
		writer = new R09UnifiedDatabase(file);
		reader = new R09UnifiedDatabase(file);
	});
	afterAll(() => {
		reader.close();
		writer.close();
		rmSync(dir, {recursive: true, force: true});
	});
	it('covers all migrated feature tables exactly once', () => {
		expect(tables).toHaveLength(80);
		expect(new Set(tables.map((t) => t.table)).size).toBe(80);
		expect(writer.db.query('PRAGMA foreign_key_check').all()).toEqual([]);
	});
	it('detects a deletion that affected no rows and preserves the live version', () => {
		const {table, create} = tables[0];
		const repo = create(writer);
		const row = repo.insert({
			id: randomUUID(),
			tenantId: 'race',
			idempotencyKey: 'race',
			status: 'CREATED',
			payload: {title: 'draft', frames: 30},
		});
		writer.db.exec(
			`CREATE TEMP TRIGGER reject_write BEFORE UPDATE OF deleted_at ON ${table} BEGIN SELECT RAISE(IGNORE); END`,
		);
		try {
			requireError(
				() => repo.softDelete(row.tenantId, row.id, row.version),
				[409],
			);
			expect(repo.getActiveById(row.tenantId, row.id)).toEqual(row);
		} finally {
			writer.db.exec('DROP TRIGGER reject_write');
		}
	});
	it('isolates concurrent legacy adapter lookups and fails closed outside a scope', async () => {
		const repo = new R09EntityRepository<Payload>(
			writer,
			'remotion_core_f01_state_f01',
		);
		const row = repo.insert({
			id: randomUUID(),
			tenantId: 'alpha',
			idempotencyKey: 'scope',
			status: 'CREATED',
			payload: {title: 'draft', frames: 30},
		});
		requireError(() => repo.getRawById(row.id), [403]);
		const concurrent = await Promise.all(
			['alpha', 'beta'].map((tenant) =>
				withFeatureTenant(tenant, async () => {
					await Promise.resolve();
					return repo.getRawById(row.id);
				}),
			),
		);
		expect(concurrent).toEqual([row, null]);
		requireError(
			() => withFeatureTenant('beta', () => repo.getRawById(row.id, 'alpha')),
			[403],
		);
		requireError(
			() =>
				withFeatureTenant('beta', () =>
					withFeatureTenant('alpha', () => repo.getRawById(row.id)),
				),
			[403],
		);
		requireError(
			() => withFeatureTenant('', () => repo.getRawById(row.id)),
			[403],
		);
		requireError(() => repo.getRawById(row.id), [403]);
	});
	for (const {table, create} of tables) {
		it(
			table + ' scopes writes, rejects stale updates and keeps deletion final',
			() => {
				const repo = create(writer),
					other = create(reader);
				const id = randomUUID(),
					tenantId = 'one',
					idempotencyKey = 'first';
				const first = {
					id,
					tenantId,
					idempotencyKey,
					status: 'CREATED',
					payload: {title: "Frame '一'", frames: 30},
				};
				const edit = {
					...first,
					expectedVersion: 1,
					status: 'UPDATED',
					payload: {title: 'next', frames: 60},
				};
				expect(repo.getActiveById(tenantId, id)).toBeNull();
				expect(repo.findByIdempotencyKey(tenantId, idempotencyKey)).toBeNull();
				requireError(() => repo.updateWithOptimisticLock(edit), [404]);
				requireError(() => repo.softDelete(tenantId, id), [404]);
				const inserted: EntityRecord<Payload> = repo.insert(first);
				expect(inserted.version).toBe(1);
				expect(inserted.auditChecksum).toMatch(/^[0-9a-f]{64}$/);
				expect(other.findByIdempotencyKey(tenantId, idempotencyKey)).toEqual(
					inserted,
				);
				expect(() => other.insert({...first, id: randomUUID()})).toThrow();
				expect(other.getActiveById('two', id)).toBeNull();
				expect(other.findByIdempotencyKey('two', idempotencyKey)).toBeNull();
				expect(other.listActive('two')).toEqual([]);
				requireError(
					() => other.updateWithOptimisticLock({...edit, tenantId: 'two'}),
					[404],
				);
				requireError(() => other.softDelete('two', id), [404]);
				const second = other.insert({
					...first,
					id: randomUUID(),
					tenantId: 'two',
				});
				expect(repo.listActive(tenantId)).toEqual([inserted]);
				expect(other.listActive('two')).toEqual([second]);
				const updated = repo.updateWithOptimisticLock(edit);
				expect(updated.version).toBe(2);
				expect(updated.payload).toEqual(edit.payload);
				expect(updated.auditChecksum).not.toBe(inserted.auditChecksum);
				requireError(() => other.updateWithOptimisticLock(edit), [409]);
				expect(other.getActiveById(tenantId, id)).toEqual(updated);
				requireError(() => other.softDelete(tenantId, id, 1), [409]);
				expect(other.getActiveById(tenantId, id)).toEqual(updated);
				const deleted = other.softDelete(tenantId, id, 2);
				expect(deleted.auditChecksum).not.toBe(updated.auditChecksum);

				expect(deleted.version).toBe(3);
				expect(deleted.deletedAt).toBeTruthy();
				expect(repo.getActiveById(tenantId, id)).toBeNull();
				expect(repo.findByIdempotencyKey(tenantId, idempotencyKey)).toEqual(
					deleted,
				);
				expect(repo.listActive(tenantId)).toEqual([]);
				requireError(
					() => repo.updateWithOptimisticLock({...edit, expectedVersion: 3}),
					[410],
				);
				requireError(() => repo.softDelete(tenantId, id), [410]);
				expect(repo.getActiveById('two', second.id)).toEqual(second);
			},
		);
	}
});
