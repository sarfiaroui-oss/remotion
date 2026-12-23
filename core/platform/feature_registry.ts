import type {Domain} from './domain';
export type RegisteredFeature = {
	featureId: string;
	batch: number;
	name: string;
	primaryRoute: string;
	aliasRoute: string;
	domain?: () => Domain;
};

export const R09_FEATURE_REGISTRY: readonly RegisteredFeature[] = [
	// Batch 1
	{
		featureId: 'R09-F01',
		batch: 1,
		name: 'Distributed Lambda/CloudRun Render Farm',
		primaryRoute: '/api/v2/remotion/distributed-lambda-cloudrun-render-farm',
		aliasRoute: '/api/v2/remotion/render-farm',
	},
	{
		featureId: 'R09-F02',
		batch: 1,
		name: 'JSON-Driven Data-to-Video Templates',
		primaryRoute: '/api/v2/remotion/json-driven-data-to-video-templates',
		aliasRoute: '/api/v2/remotion/templates',
	},
	{
		featureId: 'R09-F03',
		batch: 1,
		name: 'Real-Time WebGPU Preview Engine',
		primaryRoute: '/api/v2/remotion/real-time-webgpu-preview-engine',
		aliasRoute: '/api/v2/remotion/webgpu-preview',
	},
	{
		featureId: 'R09-F04',
		batch: 1,
		name: 'Dynamic Caption & Waveform Shaders',
		primaryRoute: '/api/v2/remotion/dynamic-caption-waveform-shaders',
		aliasRoute: '/api/v2/remotion/captions-waveforms',
	},
	{
		featureId: 'R09-F05',
		batch: 1,
		name: 'Multi-Aspect Social Batch Exporter',
		primaryRoute: '/api/v2/remotion/multi-aspect-social-batch-exporter',
		aliasRoute: '/api/v2/remotion/social-export',
	},
	// Batch 2
	{
		featureId: 'R09-F06',
		batch: 2,
		name: 'R02 Synchronized Audio-Timeline Engine',
		primaryRoute: '/api/v2/remotion/r02-synchronized-audio-timeline-engine',
		aliasRoute: '/api/v2/remotion/audio-timeline',
	},
	{
		featureId: 'R09-F07',
		batch: 2,
		name: 'Interactive Browser Player SDK',
		primaryRoute: '/api/v2/remotion/interactive-browser-player-sdk',
		aliasRoute: '/api/v2/remotion/player-sdk',
	},
	{
		featureId: 'R09-F08',
		batch: 2,
		name: 'CI Golden-Frame Visual Regression',
		primaryRoute: '/api/v2/remotion/ci-golden-frame-visual-regression',
		aliasRoute: '/api/v2/remotion/golden-frame',
	},
	{
		featureId: 'R09-F09',
		batch: 2,
		name: 'R22 Authzed ReBAC & Tenant Isolation',
		primaryRoute: '/api/v2/remotion/r22-authzed-rebac-tenant-isolation',
		aliasRoute: '/api/v2/remotion/rebac',
	},
	{
		featureId: 'R09-F10',
		batch: 2,
		name: 'R38 Unified AI Router & DLP Guardrails',
		primaryRoute: '/api/v2/remotion/r38-unified-ai-router-dlp-guardrails',
		aliasRoute: '/api/v2/remotion/ai-router',
	},
	// Batch 3
	{
		featureId: 'R09-F11',
		batch: 3,
		name: 'R07 Telemetry, Error & Usage Metering Hook',
		primaryRoute: '/api/v2/remotion/r07-telemetry-error-usage-metering-hook',
		aliasRoute: '/api/v2/remotion/telemetry',
	},
	{
		featureId: 'R09-F12',
		batch: 3,
		name: 'Typed MCP Server & Tool-Schema Contract',
		primaryRoute: '/api/v2/remotion/typed-mcp-server-tool-schema-contract',
		aliasRoute: '/api/v2/remotion/mcp',
	},
	{
		featureId: 'R09-F13',
		batch: 3,
		name: 'R03 CloudEvents & Durable Workflow Bridge',
		primaryRoute: '/api/v2/remotion/r03-cloudevents-durable-workflow-bridge',
		aliasRoute: '/api/v2/remotion/workflow-bridge',
	},
	{
		featureId: 'R09-F14',
		batch: 3,
		name: 'R24 Hybrid Lexical-Vector Search Adapter',
		primaryRoute: '/api/v2/remotion/r24-hybrid-lexical-vector-search-adapter',
		aliasRoute: '/api/v2/remotion/search',
	},
	{
		featureId: 'R09-F15',
		batch: 3,
		name: 'Automated Contract, Load & Regression CI Suite',
		primaryRoute:
			'/api/v2/remotion/automated-contract-load-regression-ci-suite',
		aliasRoute: '/api/v2/remotion/ci-suite',
	},
	// Batch 4
	{
		featureId: 'R09-F16',
		batch: 4,
		name: 'Frozen v1.0 OpenAPI/gRPC & Typed Client SDKs',
		primaryRoute: '/api/v2/remotion/frozen-v1-0-openapi-grpc-typed-client-sdks',
		aliasRoute: '/api/v2/remotion/sdk-v1',
	},
	{
		featureId: 'R09-F17',
		batch: 4,
		name: 'Postgres/Object-Store Partitioning & Backup',
		primaryRoute: '/api/v2/remotion/postgres-object-store-partitioning-backup',
		aliasRoute: '/api/v2/remotion/storage-partitions',
	},
	{
		featureId: 'R09-F18',
		batch: 4,
		name: 'R08 Zero-Knowledge E2EE Sensitive Vault Mode',
		primaryRoute:
			'/api/v2/remotion/r08-zero-knowledge-e2ee-sensitive-vault-mode',
		aliasRoute: '/api/v2/remotion/e2ee-vault',
	},
	{
		featureId: 'R09-F19',
		batch: 4,
		name: 'Zero-Friction Importer & Interactive Templates',
		primaryRoute:
			'/api/v2/remotion/zero-friction-importer-interactive-templates',
		aliasRoute: '/api/v2/remotion/onboarding',
	},
	{
		featureId: 'R09-F20',
		batch: 4,
		name: 'Stripe/Usage Metering & Self-Serve Billing',
		primaryRoute: '/api/v2/remotion/stripe-usage-metering-self-serve-billing',
		aliasRoute: '/api/v2/remotion/billing',
	},
	// Batch 5
	{
		featureId: 'R09-F21',
		batch: 5,
		name: 'Edge Caching, Streaming & Latency Optimization',
		primaryRoute:
			'/api/v2/remotion/edge-caching-streaming-latency-optimization',
		aliasRoute: '/api/v2/remotion/edge-cache',
	},
	{
		featureId: 'R09-F22',
		batch: 5,
		name: 'R11 CRDT Multiplayer Co-Editing & Presence',
		primaryRoute: '/api/v2/remotion/r11-crdt-multiplayer-co-editing-presence',
		aliasRoute: '/api/v2/remotion/crdt',
	},
	{
		featureId: 'R09-F23',
		batch: 5,
		name: 'R37 Embedded Analytics & Executive Dashboards',
		primaryRoute:
			'/api/v2/remotion/r37-embedded-analytics-executive-dashboards',
		aliasRoute: '/api/v2/remotion/bi-embed',
	},
	{
		featureId: 'R09-F24',
		batch: 5,
		name: 'R01 Deterministic PDF & Branded Report Export',
		primaryRoute:
			'/api/v2/remotion/r01-deterministic-pdf-branded-report-export',
		aliasRoute: '/api/v2/remotion/pdf-export',
	},
	{
		featureId: 'R09-F25',
		batch: 5,
		name: 'R16 Feature Flags & Controlled Rollout SDK',
		primaryRoute: '/api/v2/remotion/r16-feature-flags-controlled-rollout-sdk',
		aliasRoute: '/api/v2/remotion/flags',
	},
	// Batch 6
	{
		featureId: 'R09-F26',
		batch: 6,
		name: 'R25 Branded Email Edge & Inbound Reply Pipe',
		primaryRoute: '/api/v2/remotion/r25-branded-email-edge-inbound-reply-pipe',
		aliasRoute: '/api/v2/remotion/email-edge',
	},
	{
		featureId: 'R09-F27',
		batch: 6,
		name: 'SSO (SAML/OIDC), SCIM & Immutable Audit Log',
		primaryRoute: '/api/v2/remotion/sso-saml-oidc-scim-immutable-audit-log',
		aliasRoute: '/api/v2/remotion/sso-scim',
	},
	{
		featureId: 'R09-F28',
		batch: 6,
		name: 'R42 LightRAG Multi-Hop Context Enrichment',
		primaryRoute: '/api/v2/remotion/r42-lightrag-multi-hop-context-enrichment',
		aliasRoute: '/api/v2/remotion/graph-rag',
	},
	{
		featureId: 'R09-F29',
		batch: 6,
		name: 'R02 Multilingual TTS & R10 Voice Command Mode',
		primaryRoute:
			'/api/v2/remotion/r02-multilingual-tts-r10-voice-command-mode',
		aliasRoute: '/api/v2/remotion/voice-tts',
	},
	{
		featureId: 'R09-F30',
		batch: 6,
		name: 'R34 Neural OCR & R43 Attachment Ingestion',
		primaryRoute: '/api/v2/remotion/r34-neural-ocr-r43-attachment-ingestion',
		aliasRoute: '/api/v2/remotion/neural-ocr',
	},
	// Batch 7
	{
		featureId: 'R09-F31',
		batch: 7,
		name: 'Air-Gapped Sovereign Docker/Helm Bundle',
		primaryRoute: '/api/v2/remotion/air-gapped-sovereign-docker-helm-bundle',
		aliasRoute: '/api/v2/remotion/sovereign-bundle',
	},
	{
		featureId: 'R09-F32',
		batch: 7,
		name: 'Sandboxed Plugin & Marketplace Hook Runtime',
		primaryRoute: '/api/v2/remotion/sandboxed-plugin-marketplace-hook-runtime',
		aliasRoute: '/api/v2/remotion/plugin-runtime',
	},
	{
		featureId: 'R09-F33',
		batch: 7,
		name: 'Full i18n, RTL & Regional Compliance Pack',
		primaryRoute: '/api/v2/remotion/full-i18n-rtl-regional-compliance-pack',
		aliasRoute: '/api/v2/remotion/i18n-pack',
	},
	{
		featureId: 'R09-F34',
		batch: 7,
		name: 'Offline-First Responsive PWA & Push Alerts',
		primaryRoute: '/api/v2/remotion/offline-first-responsive-pwa-push-alerts',
		aliasRoute: '/api/v2/remotion/mobile-pwa',
	},
	{
		featureId: 'R09-F35',
		domain: () =>
			require('../../ai/autonomous-v2/self_optimizing_autonomous_domain_agent_v2_service')
				.default,
		batch: 7,
		name: 'Self-Optimizing Autonomous Domain Agent v2',
		primaryRoute: '/api/v2/remotion/self-optimizing-autonomous-domain-agent-v2',
		aliasRoute: '/api/v2/remotion/autonomous-agent',
	},
	// Batch 8
	{
		featureId: 'R09-F36',
		batch: 8,
		name: 'Active-Active Multi-Region Geo-Replication',
		primaryRoute: '/api/v2/remotion/active-active-multi-region-geo-replication',
		aliasRoute: '/api/v2/remotion/multi-region',
	},
	{
		featureId: 'R09-F37',
		batch: 8,
		name: 'Cross-Org Federated Sharing & Data Marketplace',
		primaryRoute:
			'/api/v2/remotion/cross-org-federated-sharing-data-marketplace',
		aliasRoute: '/api/v2/remotion/federation',
	},
	{
		featureId: 'R09-F38',
		batch: 8,
		name: 'Standalone Web Application',
		primaryRoute: '/api/v2/remotion/standalone-web-application',
		aliasRoute: '/api/v2/remotion/web-app',
	},
	{
		featureId: 'R09-F39',
		batch: 8,
		name: 'Standalone Desktop Application',
		primaryRoute: '/api/v2/remotion/standalone-desktop-application',
		aliasRoute: '/api/v2/remotion/desktop-app',
	},
	{
		featureId: 'R09-F40',
		batch: 8,
		name: 'Final Platform Integration',
		primaryRoute: '/api/v2/remotion/final-platform-integration',
		aliasRoute: '/api/v2/remotion/platform-integration',
	},
	// Batch 9
	{
		featureId: 'R09-F41',
		batch: 9,
		name: 'WebGPU/WGSL Shader Compositor',
		primaryRoute: '/api/v2/remotion/webgpu-wgsl-shader-compositor',
		aliasRoute: '/api/v2/remotion/wgsl-compositor',
	},
	{
		featureId: 'R09-F42',
		batch: 9,
		name: 'Speculative Frame-Delta Cache',
		primaryRoute: '/api/v2/remotion/speculative-frame-delta-cache',
		aliasRoute: '/api/v2/remotion/frame-delta-cache',
	},
	{
		featureId: 'R09-F43',
		batch: 9,
		name: 'Zero-Copy WebCodecs 4K Browser Export',
		primaryRoute: '/api/v2/remotion/zero-copy-webcodecs-4k-browser-export',
		aliasRoute: '/api/v2/remotion/webcodecs-export',
	},
	{
		featureId: 'R09-F44',
		batch: 9,
		name: 'Multi-Region Lambda-GPU Edge Router',
		primaryRoute: '/api/v2/remotion/multi-region-lambda-gpu-edge-router',
		aliasRoute: '/api/v2/remotion/lambda-gpu-router',
	},
	{
		featureId: 'R09-F45',
		batch: 9,
		name: 'Deterministic SSIM Regression CI Gate',
		primaryRoute: '/api/v2/remotion/deterministic-ssim-regression-ci-gate',
		aliasRoute: '/api/v2/remotion/ssim-ci-gate',
	},
	// Batch 10
	{
		featureId: 'R09-F46',
		batch: 10,
		name: 'R02 Word-Synced Kinetic Captions',
		primaryRoute: '/api/v2/remotion/r02-word-synced-kinetic-captions',
		aliasRoute: '/api/v2/remotion/kinetic-captions',
	},
	{
		featureId: 'R09-F47',
		batch: 10,
		name: 'R17 Generative B-Roll Alpha Bridge',
		primaryRoute: '/api/v2/remotion/r17-generative-b-roll-alpha-bridge',
		aliasRoute: '/api/v2/remotion/broll-alpha-bridge',
	},
	{
		featureId: 'R09-F48',
		batch: 10,
		name: 'R30 Slide-Deck-to-Video Compiler',
		primaryRoute: '/api/v2/remotion/r30-slide-deck-to-video-compiler',
		aliasRoute: '/api/v2/remotion/slide-to-video',
	},
	{
		featureId: 'R09-F49',
		batch: 10,
		name: 'Live Data-Binding Stream Renderer',
		primaryRoute: '/api/v2/remotion/live-data-binding-stream-renderer',
		aliasRoute: '/api/v2/remotion/live-stream-renderer',
	},
	{
		featureId: 'R09-F50',
		batch: 10,
		name: 'Parametric Brand-Token Lock Compiler',
		primaryRoute: '/api/v2/remotion/parametric-brand-token-lock-compiler',
		aliasRoute: '/api/v2/remotion/brand-token-lock',
	},
	// Batch 11
	{
		featureId: 'R09-F51',
		batch: 11,
		name: '1M-Batch CRM Hyper-Personalization Farm',
		primaryRoute: '/api/v2/remotion/1m-batch-crm-hyper-personalization-farm',
		aliasRoute: '/api/v2/remotion/crm-personalization-farm',
	},
	{
		featureId: 'R09-F52',
		batch: 11,
		name: 'Interactive Branching HTML5 Player',
		primaryRoute: '/api/v2/remotion/interactive-branching-html5-player',
		aliasRoute: '/api/v2/remotion/branching-player',
	},
	{
		featureId: 'R09-F53',
		batch: 11,
		name: 'Multi-Aspect Responsive Auto-Layout',
		primaryRoute: '/api/v2/remotion/multi-aspect-responsive-auto-layout',
		aliasRoute: '/api/v2/remotion/responsive-auto-layout',
	},
	{
		featureId: 'R09-F54',
		batch: 11,
		name: 'SaaS Product-Demo DOM Replay Engine',
		primaryRoute: '/api/v2/remotion/saas-product-demo-dom-replay-engine',
		aliasRoute: '/api/v2/remotion/dom-replay-engine',
	},
	{
		featureId: 'R09-F55',
		batch: 11,
		name: 'R37 SQL-BI Animated Chart Storyteller',
		primaryRoute: '/api/v2/remotion/r37-sql-bi-animated-chart-storyteller',
		aliasRoute: '/api/v2/remotion/sql-bi-chart-storyteller',
	},
	// Batch 12
	{
		featureId: 'R09-F56',
		batch: 12,
		name: 'C2PA Cryptographic Provenance Injector',
		primaryRoute: '/api/v2/remotion/c2pa-cryptographic-provenance-injector',
		aliasRoute: '/api/v2/remotion/c2pa-provenance',
	},
	{
		featureId: 'R09-F57',
		batch: 12,
		name: '646-Locale RTL/CJK/Indic Safe-Area Engine',
		primaryRoute: '/api/v2/remotion/646-locale-rtl-cjk-indic-safe-area-engine',
		aliasRoute: '/api/v2/remotion/locale-safe-area',
	},
	{
		featureId: 'R09-F58',
		batch: 12,
		name: 'Audio-Reactive Beat & Stem Motion Driver',
		primaryRoute: '/api/v2/remotion/audio-reactive-beat-stem-motion-driver',
		aliasRoute: '/api/v2/remotion/beat-motion-driver',
	},
	{
		featureId: 'R09-F59',
		batch: 12,
		name: 'R23 OpenCut Parametric MOGRT-Next Bridge',
		primaryRoute: '/api/v2/remotion/r23-opencut-parametric-mogrt-next-bridge',
		aliasRoute: '/api/v2/remotion/mogrt-next-bridge',
	},
	{
		featureId: 'R09-F60',
		batch: 12,
		name: 'Warm Chromium Multiplexer Pool',
		primaryRoute: '/api/v2/remotion/warm-chromium-multiplexer-pool',
		aliasRoute: '/api/v2/remotion/chromium-pool',
	},
	{
		featureId: 'R09-F61',
		batch: 13,
		name: '3D Product-Turntable USDZ/glTF Engine',
		primaryRoute: '/api/v2/remotion/3d-product-turntable-usdz-gltf-engine',
		aliasRoute: '/api/v2/remotion/turntable-3d',
	},
	{
		featureId: 'R09-F62',
		batch: 13,
		name: 'Prompt-to-Validated-TSX Compiler',
		primaryRoute: '/api/v2/remotion/prompt-to-validated-tsx-compiler',
		aliasRoute: '/api/v2/remotion/prompt-tsx-compiler',
	},
	{
		featureId: 'R09-F63',
		batch: 13,
		name: 'Spot-GPU & ARM64 Graviton Cost Scheduler',
		primaryRoute: '/api/v2/remotion/spot-gpu-arm64-graviton-cost-scheduler',
		aliasRoute: '/api/v2/remotion/spot-cost-scheduler',
	},
	{
		featureId: 'R09-F64',
		batch: 13,
		name: 'Live A/B Creative Matrix & R16 Attribution',
		primaryRoute: '/api/v2/remotion/live-ab-creative-matrix-r16-attribution',
		aliasRoute: '/api/v2/remotion/ab-creative-matrix',
	},
	{
		featureId: 'R09-F65',
		batch: 13,
		name: 'Broadcast HDR10 / ProRes 4444 Alpha Pipe',
		primaryRoute: '/api/v2/remotion/broadcast-hdr10-prores-4444-alpha-pipe',
		aliasRoute: '/api/v2/remotion/hdr10-prores-pipe',
	},
	{
		featureId: 'R09-F66',
		batch: 14,
		name: 'Figma/Lottie-to-Typed-TSX Transpiler',
		primaryRoute: '/api/v2/remotion/figma-lottie-to-typed-tsx-transpiler',
		aliasRoute: '/api/v2/remotion/figma-lottie-tsx',
	},
	{
		featureId: 'R09-F67',
		batch: 14,
		name: 'Zero-PII Enclave Render Mode (R08 E2EE)',
		primaryRoute: '/api/v2/remotion/zero-pii-enclave-render-mode-r08-e2ee',
		aliasRoute: '/api/v2/remotion/zero-pii-enclave',
	},
	{
		featureId: 'R09-F68',
		batch: 14,
		name: 'WCAG 2.2 Audio-Desc & CEA-608/WebVTT',
		primaryRoute: '/api/v2/remotion/wcag-2-2-audio-desc-cea-608-webvtt',
		aliasRoute: '/api/v2/remotion/wcag-captions-ad',
	},
	{
		featureId: 'R09-F69',
		batch: 14,
		name: 'Frame-Pinned Creative Review Portal',
		primaryRoute: '/api/v2/remotion/frame-pinned-creative-review-portal',
		aliasRoute: '/api/v2/remotion/frame-review-portal',
	},
	{
		featureId: 'R09-F70',
		batch: 14,
		name: 'Podcast & Webinar Clip-Factory Autopilot',
		primaryRoute: '/api/v2/remotion/podcast-webinar-clip-factory-autopilot',
		aliasRoute: '/api/v2/remotion/podcast-clip-factory',
	},
	{
		featureId: 'R09-F71',
		batch: 15,
		name: 'Distributed Asset-Prefetch & R13 Proxy',
		primaryRoute: '/api/v2/remotion/distributed-asset-prefetch-r13-proxy',
		aliasRoute: '/api/v2/remotion/asset-prefetch-proxy',
	},
	{
		featureId: 'R09-F72',
		batch: 15,
		name: 'Live E-Commerce Feed-to-Video Ad Engine',
		primaryRoute: '/api/v2/remotion/live-e-commerce-feed-to-video-ad-engine',
		aliasRoute: '/api/v2/remotion/ecommerce-feed-ads',
	},
	{
		featureId: 'R09-F73',
		batch: 15,
		name: 'Sub-Frame Optical-Flow Motion Blur',
		primaryRoute: '/api/v2/remotion/sub-frame-optical-flow-motion-blur',
		aliasRoute: '/api/v2/remotion/optical-flow-blur',
	},
	{
		featureId: 'R09-F74',
		batch: 15,
		name: 'Sandboxed Multi-Tenant TSX AST Guard',
		primaryRoute: '/api/v2/remotion/sandboxed-multi-tenant-tsx-ast-guard',
		aliasRoute: '/api/v2/remotion/tsx-ast-guard',
	},
	{
		featureId: 'R09-F75',
		batch: 15,
		name: 'Enterprise Quota & Per-Frame Metering',
		primaryRoute: '/api/v2/remotion/enterprise-quota-per-frame-metering',
		aliasRoute: '/api/v2/remotion/per-frame-metering',
	},
	{
		featureId: 'R09-F76',
		batch: 16,
		name: 'MCP Programmatic Video-Ops Server',
		primaryRoute: '/api/v2/remotion/mcp-programmatic-video-ops-server',
		aliasRoute: '/api/v2/remotion/mcp-video-ops',
	},
	{
		featureId: 'R09-F77',
		batch: 16,
		name: 'Air-Gapped Sovereign Render Appliance',
		primaryRoute: '/api/v2/remotion/air-gapped-sovereign-render-appliance',
		aliasRoute: '/api/v2/remotion/sovereign-appliance',
	},
	{
		featureId: 'R09-F78',
		batch: 16,
		name: 'P5 Atelier Orchestrator & Template Store',
		primaryRoute: '/api/v2/remotion/p5-atelier-orchestrator-template-store',
		aliasRoute: '/api/v2/remotion/atelier-template-store',
	},
	{
		featureId: 'R09-F79',
		batch: 16,
		name: 'Open-Weight AI Model Research & Unit Economics',
		primaryRoute:
			'/api/v2/remotion/open-weight-ai-model-research-unit-economics',
		aliasRoute: '/api/v2/remotion/open-weight-economics',
	},
	{
		featureId: 'R09-F80',
		batch: 16,
		name: 'Autonomous Natural-Language AI Execution',
		primaryRoute: '/api/v2/remotion/autonomous-natural-language-ai-execution',
		aliasRoute: '/api/v2/remotion/autonomous-nl-video',
	},
] as const;

export function buildUnifiedOpenApiSpec(): Record<string, unknown> {
	const paths: Record<string, unknown> = {};
	const operation = (
		summary: string,
		write = false,
		body = false,
		stream = false,
		create = false,
	) => ({
		summary,
		...(write
			? {
					parameters: [
						{
							name: 'Idempotency-Key',
							in: 'header',
							required: true,
							schema: {type: 'string', minLength: 1, maxLength: 128},
						},
					],
				}
			: {}),
		...(body
			? {
					requestBody: {
						required: true,
						content: {'application/json': {schema: {type: 'object'}}},
					},
				}
			: {}),
		responses: {
			[create ? '201' : '200']: {
				description: summary,
				content: {
					[stream ? 'text/event-stream' : 'application/json']: {
						schema: {type: stream ? 'string' : 'object'},
					},
				},
			},
			default: {description: 'Request rejected'},
		},
	});
	for (const route of [
		'health',
		'openapi.json',
		'usage',
		'audit',
		'audit/verify',
		'events/stream',
	]) {
		paths['/api/v2/remotion/' + route] = {
			get: operation(route, false, false, route === 'events/stream'),
		};
	}
	paths['/api/v2/session/bootstrap'] = {
		get: operation('Authenticated session'),
	};
	const parameters = [
		{
			name: 'id',
			in: 'path',
			required: true,
			schema: {type: 'string', format: 'uuid'},
		},
	];
	const mutate = (summary: string, body = false) => {
		const op = operation(summary, true, body);
		return {
			...op,
			parameters: [
				...(op.parameters ?? []),
				{
					name: 'If-Match',
					in: 'header',
					required: true,
					schema: {type: 'string'},
				},
			],
		};
	};
	for (const f of R09_FEATURE_REGISTRY)
		for (const route of [f.primaryRoute, f.aliasRoute]) {
			if (f.domain) {
				paths[route] = {
					get: operation('List ' + f.name),
					post: operation('Create ' + f.name, true, true, false, true),
				};
				paths[route + '/{id}'] = {
					parameters,
					get: operation('Inspect ' + f.name),
					patch: mutate('Transition ' + f.name, true),
					delete: mutate('Archive ' + f.name),
				};
				paths[route + '/{id}/stream'] = {
					parameters,
					get: operation('Follow ' + f.name, false, false, true),
				};
			}
			const path = route + '/drafts',
				item = path + '/{id}';
			paths[path] = {
				get: operation('List drafts for ' + f.name),
				post: operation('Create draft for ' + f.name, true, true, false, true),
			};
			paths[item] = {
				parameters,
				get: operation('Read draft'),
				patch: mutate('Edit draft', true),
				delete: mutate('Archive draft'),
			};
			paths[item + '/execute'] = {
				parameters,
				post: mutate('Compile a draft artifact'),
			};
			paths[item + '/verify'] = {
				parameters,
				post: operation('Verify saved artifacts'),
			};
			for (const sub of ['runs', 'artifacts', 'events'])
				paths[item + '/' + sub] = {
					parameters,
					get: operation('Read draft ' + sub, false, false, sub === 'events'),
				};
		}
	return {
		openapi: '3.1.0',
		info: {
			title: 'Remotion Studio draft API',
			version: '2.0.0',
			description:
				'Tenant-scoped draft and artifact compilation for ' +
				R09_FEATURE_REGISTRY.length +
				' registered features.',
		},
		components: {
			securitySchemes: {
				ApiKeyAuth: {type: 'apiKey', in: 'header', name: 'x-api-key'},
				BearerSessionAuth: {type: 'http', scheme: 'bearer'},
				CookieAuth: {type: 'apiKey', in: 'cookie', name: 'remotion_session'},
			},
		},
		security: [{ApiKeyAuth: []}, {BearerSessionAuth: []}, {CookieAuth: []}],
		paths,
	};
}
