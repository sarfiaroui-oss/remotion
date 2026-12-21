import {createHash} from 'node:crypto';
import {R09_FEATURE_REGISTRY} from './feature_registry';

export type CompiledFeatureArtifact = {
	artifactKind: string;
	mimeType: string;
	filename: string;
	contentText: string;
	summary: Record<string, unknown>;
};

type FeatureSpec = {batch: number; domain: string; title: string};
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
		const sorted: Record<string, unknown> = Object.create(null);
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
	const componentName = 'Composition' + safeIdent(entityId, 'RemotionFeature');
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
				`\t\t'--remotion-safe-top': ${JSON.stringify(safeTop)},`,
				`\t\t'--remotion-safe-right': ${JSON.stringify(safeRight)},`,
				`\t\t'--remotion-safe-bottom': ${JSON.stringify(safeBottom)},`,
				`\t\t'--remotion-safe-left': ${JSON.stringify(safeLeft)},`,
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
	if (!/^\/[a-zA-Z0-9_/-]+$/.test(basePath))
		throw new TypeError('Invalid API base path');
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
				parameters: [
					{in: 'path', name: 'id', required: true, schema: {type: 'string'}},
				],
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
	const manifest = {
		schemaVersion: 'r09.manifest.v1',
		featureId,
		entityId,
		tenantId,
		batch: spec.batch,
		domain: spec.domain,
		title: spec.title,

		payloadDigest,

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
	const normalizedEntityId = entityId;
	const normalizedTenantId = tenantId;
	const entry = R09_FEATURE_REGISTRY.find(
		(f) => f.featureId === normalizedFeatureId,
	);
	if (
		!entry ||
		![entityId, tenantId].every((id) =>
			/^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,127}$/.test(id),
		) ||
		!isRecord(payload)
	)
		throw new TypeError('Valid identity, feature and object payload required');
	const spec: FeatureSpec = {
		batch: entry.batch,
		domain: entry.primaryRoute,
		title: entry.name,
	};
	const payloadRecord = payload;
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
