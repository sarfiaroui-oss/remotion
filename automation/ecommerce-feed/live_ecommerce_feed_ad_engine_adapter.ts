import {createHash, createHmac} from 'node:crypto';
import {DomainHttpError} from '../../core/database/r09_batch1_store';
import type {
	EcommerceFeedCreateInput,
	EcommerceFeedPayload,
} from './live_ecommerce_feed_ad_engine_schema';

const FEED_SPIKE_DEBOUNCE_THRESHOLD = 20;
const RENDER_LATENCY_SLA_SECONDS = 120;

const BLOCKED_HOSTS = new Set([
	'localhost',
	'127.0.0.1',
	'::1',
	'::',
	'0.0.0.0',
	'169.254.169.254',
	'metadata.google.internal',
	'metadata.goog',
]);

function isPrivateOrReservedIpv4(host: string): boolean {
	return (
		/^127\./.test(host) ||
		/^10\./.test(host) ||
		/^0\./.test(host) ||
		/^192\.168\./.test(host) ||
		/^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
		/^169\.254\./.test(host) ||
		/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host)
	);
}

function isIpv6MappedPrivate(rawHost: string): boolean {
	if (rawHost.startsWith('::ffff:')) {
		const mapped = rawHost.slice(7);
		if (BLOCKED_HOSTS.has(mapped) || isPrivateOrReservedIpv4(mapped)) {
			return true;
		}
		const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
		if (hexMatch) {
			const hi = Number.parseInt(hexMatch[1]!, 16);
			const lo = Number.parseInt(hexMatch[2]!, 16);
			const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
			return BLOCKED_HOSTS.has(ipv4) || isPrivateOrReservedIpv4(ipv4);
		}
		return true;
	}
	return false;
}

export function assertSsrfSafeWebhookUrl(url: string): URL {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			'Webhook URL is malformed and blocked',
		);
	}

	if (parsed.protocol !== 'https:') {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			'Only https:// webhook URLs are permitted',
		);
	}

	const rawHost = parsed.hostname
		.toLowerCase()
		.replace(/^\[/, '')
		.replace(/\]$/, '');
	const isNumericOrHexIp =
		/^\d+$/.test(rawHost) ||
		/^0x[0-9a-f]+$/i.test(rawHost) ||
		/^0[0-7]+\./.test(rawHost);
	const isPrivateIpv6 =
		rawHost.includes(':') &&
		(rawHost.startsWith('fc') ||
			rawHost.startsWith('fd') ||
			rawHost.startsWith('fe80:') ||
			rawHost === '::1' ||
			rawHost === '::' ||
			isIpv6MappedPrivate(rawHost));

	if (
		BLOCKED_HOSTS.has(rawHost) ||
		rawHost.endsWith('.local') ||
		rawHost.endsWith('.localhost') ||
		rawHost.endsWith('.internal') ||
		isPrivateOrReservedIpv4(rawHost) ||
		isNumericOrHexIp ||
		isPrivateIpv6
	) {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			'Webhook URL targets a blocked loopback, private, link-local, or metadata address',
		);
	}

	return parsed;
}

function sha256Hex(input: string): string {
	return createHash('sha256').update(input, 'utf8').digest('hex');
}

function hmacSha256Hex(input: string, secret: string): string {
	if (secret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}
	return createHmac('sha256', secret).update(input, 'utf8').digest('hex');
}

export function computePriceDeltaPct(
	priceCents: number,
	previousPriceCents?: number,
): number {
	if (previousPriceCents === undefined || previousPriceCents <= 0) {
		return 0;
	}
	const pct = ((priceCents - previousPriceCents) / previousPriceCents) * 100;
	return Math.round(pct * 100) / 100;
}

export function computeDeltaTsxSpecHash(input: {
	sourcePlatform: string;
	skuId: string;
	productTitle: string;
	priceCents: number;
	previousPriceCents?: number;
	currency: string;
	priceDeltaPct: number;
	debounceWindowMs: number;
	debouncedBatchWindowActive: boolean;
}): string {
	const canonical = JSON.stringify({
		currency: input.currency,
		debouncedBatchWindowActive: input.debouncedBatchWindowActive,
		debounceWindowMs: input.debounceWindowMs,
		previousPriceCents: input.previousPriceCents ?? null,
		priceCents: input.priceCents,
		priceDeltaPct: input.priceDeltaPct,
		productTitle: input.productTitle,
		skuId: input.skuId,
		sourcePlatform: input.sourcePlatform,
	});
	return sha256Hex(canonical);
}

export function buildEcommerceFeedAdPayload(
	tenantId: string,
	input: EcommerceFeedCreateInput,
	signingSecret: string,
): EcommerceFeedPayload {
	if (input.containsShopperPii === true) {
		throw new DomainHttpError(
			400,
			'SHOPPER_PII_FORBIDDEN',
			'Shopper PII is strictly forbidden in live e-commerce feed ad payloads',
		);
	}

	if (input.webhookSignatureValid === false) {
		throw new DomainHttpError(
			403,
			'INVALID_WEBHOOK_SIGNATURE',
			'Inbound e-commerce feed webhook signature verification failed',
		);
	}

	const safeUrl = assertSsrfSafeWebhookUrl(input.webhookUrl);
	const priceDeltaPct = computePriceDeltaPct(
		input.priceCents,
		input.previousPriceCents,
	);
	const debouncedBatchWindowActive =
		input.feedSpikeEventsPerSec > FEED_SPIKE_DEBOUNCE_THRESHOLD;
	const latencySlaMet =
		input.expectedRenderSeconds < RENDER_LATENCY_SLA_SECONDS;

	const deltaTsxSpecHash = computeDeltaTsxSpecHash({
		sourcePlatform: input.sourcePlatform,
		skuId: input.skuId,
		productTitle: input.productTitle,
		priceCents: input.priceCents,
		previousPriceCents: input.previousPriceCents,
		currency: input.currency,
		priceDeltaPct,
		debounceWindowMs: input.debounceWindowMs,
		debouncedBatchWindowActive,
	});

	const signatureHex = hmacSha256Hex(
		`r09-f72:${tenantId}:${input.sourcePlatform}:${input.skuId}:${deltaTsxSpecHash}`,
		signingSecret,
	);

	const auditSummary = [
		`platform=${input.sourcePlatform}`,
		`sku=${input.skuId}`,
		`price=${input.priceCents}${input.currency}`,
		`delta=${priceDeltaPct}%`,
		`debounce=${debouncedBatchWindowActive ? 'active' : 'idle'}`,
		`sla=${latencySlaMet ? 'met' : 'breached'}`,
	].join(';');

	return {
		name: input.name,
		sourcePlatform: input.sourcePlatform,
		webhookUrl: safeUrl.toString(),
		skuId: input.skuId,
		productTitle: input.productTitle,
		priceCents: input.priceCents,
		...(input.previousPriceCents !== undefined
			? {previousPriceCents: input.previousPriceCents}
			: {}),
		currency: input.currency,
		debounceWindowMs: input.debounceWindowMs,
		expectedRenderSeconds: input.expectedRenderSeconds,
		feedSpikeEventsPerSec: input.feedSpikeEventsPerSec,
		containsShopperPii: input.containsShopperPii,
		webhookSignatureValid: input.webhookSignatureValid,
		priceDeltaPct,
		debouncedBatchWindowActive,
		latencySlaMet,
		deltaTsxSpecHash,
		signatureHex,
		auditSummary,
	};
}
