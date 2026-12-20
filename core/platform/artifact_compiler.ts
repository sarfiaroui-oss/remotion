import {createHash} from 'node:crypto';

export type CompiledFeatureArtifact = {
	artifactKind: string;
	mimeType: string;
	filename: string;
	contentText: string;
	summary: Record<string, unknown>;
};

type FeatureSpec = {
	batch: number;
	domain: string;
	title: string;
	slaMs: number;
	steps: readonly string[];
};

const FEATURE_SPECS: Readonly<Record<string, FeatureSpec>> = {
	'R09-F01': {
		batch: 1,
		domain: 'compiler',
		title: 'Deterministic Render Graph',
		slaMs: 1200,
		steps: ['validate_input', 'build_dag', 'seal_checksum'],
	},
	'R09-F02': {
		batch: 1,
		domain: 'composition',
		title: 'Scene Composition Compiler',
		slaMs: 900,
		steps: ['parse_layers', 'emit_tsx', 'verify_frame_bounds'],
	},
	'R09-F03': {
		batch: 1,
		domain: 'timeline',
		title: 'Keyframe Interpolation Engine',
		slaMs: 750,
		steps: ['normalize_keyframes', 'solve_easings', 'bake_timeline'],
	},
	'R09-F04': {
		batch: 1,
		domain: 'shader',
		title: 'GPU Fragment & Compute Shader',
		slaMs: 1500,
		steps: ['validate_uniforms', 'compile_wgsl', 'compute_wgsl_digest'],
	},
	'R09-F05': {
		batch: 1,
		domain: 'audio',
		title: 'Audio Waveform Sync Engine',
		slaMs: 1100,
		steps: ['decode_peaks', 'align_beat_grid', 'export_sync_map'],
	},
	'R09-F06': {
		batch: 2,
		domain: 'assets',
		title: 'Asset Cache & Content Addressing',
		slaMs: 650,
		steps: ['resolve_uris', 'hash_payloads', 'pin_cache_entries'],
	},
	'R09-F07': {
		batch: 2,
		domain: 'assets',
		title: 'Dynamic Font Subsetting',
		slaMs: 800,
		steps: ['extract_glyphs', 'subset_woff2', 'emit_font_manifest'],
	},
	'R09-F08': {
		batch: 2,
		domain: 'color',
		title: 'ICC Color Space Pipeline',
		slaMs: 950,
		steps: ['detect_gamut', 'map_transfer_fn', 'verify_delta_e'],
	},
	'R09-F09': {
		batch: 2,
		domain: 'media',
		title: 'Smart Proxy Transcoder',
		slaMs: 1800,
		steps: ['probe_stream', 'plan_ladder', 'seal_proxy_plan'],
	},
	'R09-F10': {
		batch: 2,
		domain: 'captions',
		title: 'Timed Subtitle Aligner',
		slaMs: 850,
		steps: ['tokenize_transcript', 'align_timecodes', 'validate_reading_speed'],
	},
	'R09-F11': {
		batch: 3,
		domain: 'distributed',
		title: 'Chunked Lambda Render Planner',
		slaMs: 1400,
		steps: ['partition_frames', 'assign_workers', 'seal_chunk_plan'],
	},
	'R09-F12': {
		batch: 3,
		domain: 'distributed',
		title: 'Spot Retry & Failover Broker',
		slaMs: 700,
		steps: ['score_capacity', 'bind_fallback_zones', 'emit_retry_policy'],
	},
	'R09-F13': {
		batch: 3,
		domain: 'media',
		title: 'Stitch & Mux Assembly Plan',
		slaMs: 1300,
		steps: ['order_segments', 'validate_pts', 'build_mux_manifest'],
	},
	'R09-F14': {
		batch: 3,
		domain: 'storage',
		title: 'Signed Delivery Manifest',
		slaMs: 500,
		steps: ['resolve_bucket', 'derive_key_prefix', 'attach_integrity_digest'],
	},
	'R09-F15': {
		batch: 3,
		domain: 'qa',
		title: 'Perceptual Frame Diff Gate',
		slaMs: 1250,
		steps: ['sample_keyframes', 'compute_thresholds', 'seal_qa_policy'],
	},
	'R09-F16': {
		batch: 4,
		domain: 'sdk',
		title: 'OpenAPI 3.1 Contract Generator',
		slaMs: 600,
		steps: ['collect_schemas', 'emit_openapi_31', 'validate_refs'],
	},
	'R09-F17': {
		batch: 4,
		domain: 'webhooks',
		title: 'CloudEvents Dispatch Policy',
		slaMs: 550,
		steps: ['bind_event_types', 'configure_backoff', 'sign_subscription'],
	},
	'R09-F18': {
		batch: 4,
		domain: 'security',
		title: 'Tenant Policy & Quota Guard',
		slaMs: 450,
		steps: ['evaluate_scopes', 'compute_limits', 'seal_policy_manifest'],
	},
	'R09-F19': {
		batch: 4,
		domain: 'billing',
		title: 'Usage Metering Aggregator',
		slaMs: 600,
		steps: ['collect_counters', 'normalize_units', 'seal_ledger_snapshot'],
	},
	'R09-F20': {
		batch: 4,
		domain: 'audit',
		title: 'Tamper-Evident Audit Chain',
		slaMs: 500,
		steps: ['canonicalize_events', 'chain_hashes', 'emit_proof'],
	},
	'R09-F21': {
		batch: 5,
		domain: 'templates',
		title: 'Parameterized Template Registry',
		slaMs: 700,
		steps: ['validate_slots', 'compile_defaults', 'lock_version'],
	},
	'R09-F22': {
		batch: 5,
		domain: 'data',
		title: 'Live Data Binding Connector',
		slaMs: 900,
		steps: ['inspect_schema', 'map_bindings', 'freeze_snapshot'],
	},
	'R09-F23': {
		batch: 5,
		domain: 'brand',
		title: 'Brand Kit Token Compiler',
		slaMs: 550,
		steps: ['normalize_palette', 'validate_contrast', 'emit_token_pack'],
	},
	'R09-F24': {
		batch: 5,
		domain: 'localization',
		title: 'Locale Variant Matrix',
		slaMs: 850,
		steps: ['expand_locales', 'check_rtl', 'seal_variant_map'],
	},
	'R09-F25': {
		batch: 5,
		domain: 'batch',
		title: 'Bulk CSV Render Campaign',
		slaMs: 1100,
		steps: ['validate_rows', 'dedupe_jobs', 'build_batch_manifest'],
	},
	'R09-F26': {
		batch: 6,
		domain: 'observability',
		title: 'Render Telemetry Exporter',
		slaMs: 500,
		steps: ['define_metrics', 'bind_slos', 'seal_otel_config'],
	},
	'R09-F27': {
		batch: 6,
		domain: 'observability',
		title: 'Trace Span Correlator',
		slaMs: 450,
		steps: ['extract_trace_ids', 'link_child_runs', 'emit_trace_map'],
	},
	'R09-F28': {
		batch: 6,
		domain: 'reliability',
		title: 'Circuit Breaker Profile',
		slaMs: 400,
		steps: ['set_error_budget', 'configure_half_open', 'seal_breaker'],
	},
	'R09-F29': {
		batch: 6,
		domain: 'security',
		title: 'Payload Signature Verifier',
		slaMs: 500,
		steps: ['canonicalize_body', 'verify_hmac', 'record_attestation'],
	},
	'R09-F30': {
		batch: 6,
		domain: 'compliance',
		title: 'Data Retention & Purge Policy',
		slaMs: 650,
		steps: ['classify_assets', 'apply_ttl_rules', 'seal_retention_plan'],
	},
	'R09-F31': {
		batch: 7,
		domain: 'audio',
		title: 'Voiceover Ducking Curve',
		slaMs: 800,
		steps: ['detect_speech', 'compute_gain_envelope', 'seal_mix_graph'],
	},
	'R09-F32': {
		batch: 7,
		domain: 'audio',
		title: 'Loudness Normalization (-14 LUFS)',
		slaMs: 750,
		steps: ['measure_lufs', 'compute_true_peak', 'emit_dsp_chain'],
	},
	'R09-F33': {
		batch: 7,
		domain: 'graphics',
		title: 'Lottie Vector Bridge',
		slaMs: 900,
		steps: ['sanitize_lottie', 'map_frame_rate', 'seal_vector_manifest'],
	},
	'R09-F34': {
		batch: 7,
		domain: 'graphics',
		title: 'SVG Path Morph Planner',
		slaMs: 850,
		steps: ['resample_paths', 'align_winding', 'emit_morph_table'],
	},
	'R09-F35': {
		batch: 7,
		domain: 'graphics',
		title: 'Chart Animation Blueprint',
		slaMs: 700,
		steps: ['validate_series', 'compute_scales', 'seal_chart_spec'],
	},
	'R09-F36': {
		batch: 8,
		domain: 'ai',
		title: 'Scene Script Storyboarder',
		slaMs: 1300,
		steps: ['segment_scenes', 'assign_durations', 'seal_storyboard'],
	},
	'R09-F37': {
		batch: 8,
		domain: 'ai',
		title: 'Auto B-Roll Selector',
		slaMs: 1200,
		steps: ['score_candidates', 'check_licensing', 'lock_selection'],
	},
	'R09-F38': {
		batch: 8,
		domain: 'ai',
		title: 'Smart Crop & Subject Tracker',
		slaMs: 1150,
		steps: ['normalize_boxes', 'smooth_camera_path', 'seal_crop_track'],
	},
	'R09-F39': {
		batch: 8,
		domain: 'ai',
		title: 'Silence Removal Edit Decision List',
		slaMs: 950,
		steps: ['threshold_energy', 'merge_cuts', 'emit_edl'],
	},
	'R09-F40': {
		batch: 8,
		domain: 'ai',
		title: 'Chapter Marker Generator',
		slaMs: 750,
		steps: ['cluster_topics', 'format_timestamps', 'seal_chapters'],
	},
	'R09-F41': {
		batch: 9,
		domain: 'shader',
		title: 'Post-FX Compute Shader Pack',
		slaMs: 1600,
		steps: ['validate_passes', 'compile_wgsl_compute', 'compute_wgsl_digest'],
	},
	'R09-F42': {
		batch: 9,
		domain: '3d',
		title: 'Three.js Camera Rig Spec',
		slaMs: 1200,
		steps: ['validate_fov', 'bake_bezier_rig', 'seal_camera_spec'],
	},
	'R09-F43': {
		batch: 9,
		domain: '3d',
		title: 'GLTF Scene Asset Bundle',
		slaMs: 1350,
		steps: ['verify_meshes', 'budget_draw_calls', 'seal_gltf_manifest'],
	},
	'R09-F44': {
		batch: 9,
		domain: 'particles',
		title: 'Deterministic Particle Field',
		slaMs: 1100,
		steps: ['seed_prng', 'compute_emitters', 'seal_field_spec'],
	},
	'R09-F45': {
		batch: 9,
		domain: 'transitions',
		title: 'GLSL/WGSL Transition Registry',
		slaMs: 950,
		steps: [
			'register_blend_modes',
			'check_duration_bounds',
			'seal_transition_spec',
		],
	},
	'R09-F46': {
		batch: 10,
		domain: 'composition',
		title: 'Reusable React Motion Primitive',
		slaMs: 850,
		steps: ['validate_props', 'emit_tsx_primitive', 'verify_spring_config'],
	},
	'R09-F47': {
		batch: 10,
		domain: 'collaboration',
		title: 'Review Annotation Thread Sync',
		slaMs: 650,
		steps: ['anchor_frame_pins', 'resolve_authors', 'seal_review_bundle'],
	},
	'R09-F48': {
		batch: 10,
		domain: 'composition',
		title: 'Dynamic Lower-Third Compiler',
		slaMs: 800,
		steps: ['bind_copy_slots', 'emit_tsx_overlay', 'verify_safe_margin'],
	},
	'R09-F49': {
		batch: 10,
		domain: 'preview',
		title: 'Player Embed Configurator',
		slaMs: 550,
		steps: [
			'validate_origin_allowlist',
			'configure_controls',
			'seal_embed_manifest',
		],
	},
	'R09-F50': {
		batch: 10,
		domain: 'composition',
		title: 'Interactive Caption Overlay TSX',
		slaMs: 850,
		steps: ['compile_word_timings', 'emit_tsx_captions', 'verify_contrast'],
	},
	'R09-F51': {
		batch: 11,
		domain: 'governance',
		title: 'Release Gate Approval Policy',
		slaMs: 600,
		steps: ['check_approvers', 'verify_slos', 'seal_release_gate'],
	},
	'R09-F52': {
		batch: 11,
		domain: 'export',
		title: 'Multi-Codec Export Profile',
		slaMs: 1000,
		steps: ['resolve_profiles', 'validate_bitrates', 'seal_export_matrix'],
	},
	'R09-F53': {
		batch: 11,
		domain: 'composition',
		title: 'Multi-Aspect Safe-Zone Layout TSX',
		slaMs: 900,
		steps: ['compute_safe_zones', 'emit_css_vars', 'emit_tsx_layout'],
	},
	'R09-F54': {
		batch: 11,
		domain: 'composition',
		title: 'End-Card CTA Composition TSX',
		slaMs: 850,
		steps: ['bind_cta_tokens', 'emit_tsx_endcard', 'verify_timing_budget'],
	},
	'R09-F55': {
		batch: 11,
		domain: 'composition',
		title: 'Master Assembly Composition TSX',
		slaMs: 1100,
		steps: ['assemble_sequences', 'emit_master_tsx', 'verify_total_frames'],
	},
};

const SHADER_FEATURES = new Set<string>(['R09-F04', 'R09-F41']);
const TSX_FEATURES = new Set<string>([
	'R09-F02',
	'R09-F46',
	'R09-F48',
	'R09-F50',
	'R09-F53',
	'R09-F54',
	'R09-F55',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(
	record: Record<string, unknown>,
	key: string,
	fallback: string,
): string {
	const value = record[key];
	return typeof value === 'string' && value.trim().length > 0
		? value.trim()
		: fallback;
}

function readNumber(
	record: Record<string, unknown>,
	key: string,
	fallback: number,
): number {
	const value = record[key];
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function safeIdent(raw: string, fallback: string): string {
	const cleaned = raw.replace(/[^a-zA-Z0-9]+/g, ' ').trim();
	if (cleaned.length === 0) {
		return fallback;
	}
	const pascal = cleaned
		.split(/\s+/)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join('');
	return /^[0-9]/.test(pascal) ? `R09${pascal}` : pascal;
}

function canonicalizeValue(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item) => canonicalizeValue(item));
	}
	if (isRecord(value)) {
		const sorted: Record<string, unknown> = {};
		const keys = Object.keys(value).sort();
		for (const key of keys) {
			sorted[key] = canonicalizeValue(value[key]);
		}
		return sorted;
	}
	if (
		typeof value === 'string' ||
		typeof value === 'number' ||
		typeof value === 'boolean' ||
		value === null
	) {
		return value;
	}
	return null;
}

function sha256Hex(input: string): string {
	return createHash('sha256').update(input, 'utf8').digest('hex');
}

function compileWgslShader(
	featureId: string,
	entityId: string,
	tenantId: string,
	payload: Record<string, unknown>,
	spec: FeatureSpec,
): CompiledFeatureArtifact {
	const width = Math.max(1, Math.round(readNumber(payload, 'width', 1920)));
	const height = Math.max(1, Math.round(readNumber(payload, 'height', 1080)));
	const fps = Math.max(1, Math.round(readNumber(payload, 'fps', 30)));
	const intensity = Math.max(
		0,
		Math.min(2, readNumber(payload, 'intensity', 0.85)),
	);
	const isCompute = featureId === 'R09-F41';

	const contentText = isCompute
		? [
				`// Feature: ${featureId} (${spec.title})`,
				`// Entity: ${entityId} | Tenant: ${tenantId}`,
				'struct Params {',
				'\tframe: u32,',
				'\twidth: u32,',
				'\theight: u32,',
				'\tintensity: f32,',
				'};',
				'',
				'@group(0) @binding(0) var<uniform> params: Params;',
				'@group(0) @binding(1) var inputTex: texture_2d<f32>;',
				'@group(0) @binding(2) var outputTex: texture_storage_2d<rgba8unorm, write>;',
				'',
				'@compute @workgroup_size(8, 8, 1)',
				'fn main(@builtin(global_invocation_id) gid: vec3<u32>) {',
				'\tif (gid.x >= params.width || gid.y >= params.height) {',
				'\t\treturn;',
				'\t}',
				'\tlet coords = vec2<i32>(i32(gid.x), i32(gid.y));',
				'\tlet base = textureLoad(inputTex, coords, 0);',
				`\tlet t = f32(params.frame) / ${fps.toFixed(1)};`,
				`\tlet pulse = 1.0 + (${intensity.toFixed(3)} * 0.12 * sin(t * 6.2831853));`,
				'\tlet outColor = vec4<f32>(clamp(base.rgb * pulse, vec3<f32>(0.0), vec3<f32>(1.0)), base.a);',
				'\ttextureStore(outputTex, coords, outColor);',
				'}',
				'',
			].join('\n')
		: [
				`// Feature: ${featureId} (${spec.title})`,
				`// Entity: ${entityId} | Tenant: ${tenantId}`,
				'struct Uniforms {',
				'\tresolution: vec2<f32>,',
				'\ttime: f32,',
				'\tintensity: f32,',
				'};',
				'',
				'@group(0) @binding(0) var<uniform> u: Uniforms;',
				'',
				'@fragment',
				'fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {',
				`\tlet uv = pos.xy / vec2<f32>(${width.toFixed(1)}, ${height.toFixed(1)});`,
				'\tlet wave = 0.5 + 0.5 * sin(uv.x * 6.2831853 + u.time);',
				`\tlet glow = clamp(wave * ${intensity.toFixed(3)}, 0.0, 1.0);`,
				'\tlet color = mix(vec3<f32>(0.05, 0.07, 0.14), vec3<f32>(0.22, 0.58, 0.98), glow);',
				'\treturn vec4<f32>(color, 1.0);',
				'}',
				'',
			].join('\n');

	const checksum = sha256Hex(contentText);
	return {
		artifactKind: isCompute ? 'wgsl_compute_shader' : 'wgsl_fragment_shader',
		mimeType: 'text/wgsl',
		filename: `${entityId}.wgsl`,
		contentText,
		summary: {
			featureId,
			entityId,
			tenantId,
			stage: isCompute ? 'compute' : 'fragment',
			width,
			height,
			fps,
			intensity,
			checksum,
		},
	};
}

function compileRemotionTsx(
	featureId: string,
	entityId: string,
	tenantId: string,
	payload: Record<string, unknown>,
	spec: FeatureSpec,
): CompiledFeatureArtifact {
	const componentName = safeIdent(entityId, 'RemotionFeature');
	const title = readString(payload, 'title', spec.title);
	const subtitle = readString(
		payload,
		'subtitle',
		`${featureId} · ${tenantId}`,
	);
	const width = Math.max(1, Math.round(readNumber(payload, 'width', 1920)));
	const height = Math.max(1, Math.round(readNumber(payload, 'height', 1080)));
	const fps = Math.max(1, Math.round(readNumber(payload, 'fps', 30)));
	const durationInFrames = Math.max(
		1,
		Math.round(readNumber(payload, 'durationInFrames', fps * 5)),
	);
	const includeSafeZones = featureId === 'R09-F53';
	const safeTop = readString(payload, 'safeTop', '8%');
	const safeRight = readString(payload, 'safeRight', '6%');
	const safeBottom = readString(payload, 'safeBottom', '10%');
	const safeLeft = readString(payload, 'safeLeft', '6%');

	const safeZoneBlock = includeSafeZones
		? [
				'\tconst safeZoneCss = {',
				`\t\t'--remotion-safe-top': '${safeTop}',`,
				`\t\t'--remotion-safe-right': '${safeRight}',`,
				`\t\t'--remotion-safe-bottom': '${safeBottom}',`,
				`\t\t'--remotion-safe-left': '${safeLeft}',`,
				'\t} as React.CSSProperties;',
				'',
			].join('\n')
		: '';

	const contentText = [
		`import type React from 'react';`,
		`import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from 'remotion';`,
		'',
		`export type ${componentName}Props = {`,
		'\ttitle?: string;',
		'\tsubtitle?: string;',
		'};',
		'',
		`export const ${componentName}Meta = {`,
		`\tfeatureId: '${featureId}',`,
		`\tentityId: '${entityId}',`,
		`\ttenantId: '${tenantId}',`,
		`\twidth: ${width},`,
		`\theight: ${height},`,
		`\tfps: ${fps},`,
		`\tdurationInFrames: ${durationInFrames},`,
		'};',
		'',
		`export const ${componentName}: React.FC<${componentName}Props> = ({`,
		`\ttitle = ${JSON.stringify(title)},`,
		`\tsubtitle = ${JSON.stringify(subtitle)},`,
		'}) => {',
		'\tconst frame = useCurrentFrame();',
		'\tconst {fps} = useVideoConfig();',
		'\tconst progress = spring({frame, fps, config: {damping: 18, stiffness: 120}});',
		safeZoneBlock,
		'\treturn (',
		'\t\t<AbsoluteFill',
		'\t\t\tstyle={{',
		includeSafeZones ? '\t\t\t\t...safeZoneCss,' : '',
		`\t\t\t\tbackgroundColor: '#0b1020',`,
		`\t\t\t\tcolor: '#f8fafc',`,
		`\t\t\t\tdisplay: 'flex',`,
		`\t\t\t\tflexDirection: 'column',`,
		`\t\t\t\tjustifyContent: 'center',`,
		`\t\t\t\talignItems: 'center',`,
		includeSafeZones
			? `\t\t\t\tpadding: 'var(--remotion-safe-top) var(--remotion-safe-right) var(--remotion-safe-bottom) var(--remotion-safe-left)',`
			: `\t\t\t\tpadding: 64,`,
		'\t\t\t\topacity: progress,',
		'\t\t\t\ttransform: `translateY(${(1 - progress) * 28}px)`,',
		'\t\t\t}}',
		'\t\t>',
		`\t\t\t<h1 style={{fontSize: 64, fontWeight: 700, margin: 0}}>{title}</h1>`,
		`\t\t\t<p style={{fontSize: 28, color: '#94a3b8', marginTop: 16}}>{subtitle}</p>`,
		'\t\t</AbsoluteFill>',
		'\t);',
		'};',
		'',
	]
		.filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
		.join('\n');

	const checksum = sha256Hex(contentText);
	return {
		artifactKind: includeSafeZones
			? 'remotion_tsx_safe_zone_layout'
			: 'remotion_tsx_component',
		mimeType: 'text/typescript',
		filename: `${entityId}.tsx`,
		contentText,
		summary: {
			featureId,
			entityId,
			tenantId,
			componentName,
			width,
			height,
			fps,
			durationInFrames,
			includeSafeZones,
			checksum,
		},
	};
}

function compileOpenApiContract(
	featureId: string,
	entityId: string,
	tenantId: string,
	payload: Record<string, unknown>,
	spec: FeatureSpec,
): CompiledFeatureArtifact {
	const version = readString(payload, 'version', '2.0.0');
	const basePath = readString(
		payload,
		'basePath',
		`/api/v2/remotion/${entityId}`,
	);
	const contract = {
		openapi: '3.1.0',
		info: {
			title: `${spec.title} (${featureId})`,
			version,
			'x-tenant-scope': tenantId,
			'x-entity-id': entityId,
		},
		paths: {
			[basePath]: {
				get: {
					operationId: `list_${safeIdent(entityId, 'Entity')}`,
					responses: {
						'200': {description: 'List entities'},
					},
				},
				post: {
					operationId: `create_${safeIdent(entityId, 'Entity')}`,
					responses: {
						'201': {description: 'Entity created'},
					},
				},
			},
			[`${basePath}/{id}/execute`]: {
				post: {
					operationId: `execute_${safeIdent(entityId, 'Entity')}`,
					responses: {
						'200': {description: 'Compiled feature artifact'},
					},
				},
			},
		},
	};
	const contentText = JSON.stringify(canonicalizeValue(contract), null, '\t');
	const checksum = sha256Hex(contentText);
	return {
		artifactKind: 'openapi_contract',
		mimeType: 'application/json',
		filename: `${entityId}-openapi.json`,
		contentText,
		summary: {
			featureId,
			entityId,
			tenantId,
			openapi: '3.1.0',
			version,
			basePath,
			checksum,
		},
	};
}

function compileExecutionManifest(
	featureId: string,
	entityId: string,
	tenantId: string,
	payload: unknown,
	spec: FeatureSpec,
): CompiledFeatureArtifact {
	const canonicalPayload = canonicalizeValue(payload);
	const payloadDigest = sha256Hex(JSON.stringify(canonicalPayload));
	const executionSteps = spec.steps.map((step, index) => ({
		order: index + 1,
		name: step,
		status: 'compiled',
		targetMs: Math.round(spec.slaMs / spec.steps.length),
	}));

	const manifest = {
		schemaVersion: 'r09.manifest.v1',
		featureId,
		entityId,
		tenantId,
		batch: spec.batch,
		domain: spec.domain,
		title: spec.title,
		slaTargetMs: spec.slaMs,
		payloadDigest,
		executionSteps,
		payload: canonicalPayload,
	};
	const contentText = JSON.stringify(canonicalizeValue(manifest), null, '\t');
	const checksum = sha256Hex(contentText);
	return {
		artifactKind: 'execution_manifest',
		mimeType: 'application/json',
		filename: `${entityId}-manifest.json`,
		contentText,
		summary: {
			featureId,
			entityId,
			tenantId,
			batch: spec.batch,
			domain: spec.domain,
			slaTargetMs: spec.slaMs,
			stepCount: executionSteps.length,
			payloadDigest,
			checksum,
		},
	};
}

export function compileFeatureArtifact(
	featureId: string,
	entityId: string,
	tenantId: string,
	payload: unknown,
): CompiledFeatureArtifact {
	const normalizedFeatureId = featureId.trim().toUpperCase();
	const normalizedEntityId = entityId.trim() || 'entity';
	const normalizedTenantId = tenantId.trim() || 'default';
	const spec: FeatureSpec = FEATURE_SPECS[normalizedFeatureId] ?? {
		batch: 0,
		domain: 'generic',
		title: `Remotion Feature ${normalizedFeatureId}`,
		slaMs: 1000,
		steps: ['validate_input', 'compile_manifest', 'seal_checksum'],
	};
	const payloadRecord = isRecord(payload) ? payload : {};

	if (SHADER_FEATURES.has(normalizedFeatureId)) {
		return compileWgslShader(
			normalizedFeatureId,
			normalizedEntityId,
			normalizedTenantId,
			payloadRecord,
			spec,
		);
	}
	if (TSX_FEATURES.has(normalizedFeatureId)) {
		return compileRemotionTsx(
			normalizedFeatureId,
			normalizedEntityId,
			normalizedTenantId,
			payloadRecord,
			spec,
		);
	}
	if (normalizedFeatureId === 'R09-F16') {
		return compileOpenApiContract(
			normalizedFeatureId,
			normalizedEntityId,
			normalizedTenantId,
			payloadRecord,
			spec,
		);
	}
	return compileExecutionManifest(
		normalizedFeatureId,
		normalizedEntityId,
		normalizedTenantId,
		payload,
		spec,
	);
}
