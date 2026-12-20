import {createHash, createHmac} from 'node:crypto';
import {DomainHttpError} from '../../core/database/r09_batch1_store';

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

function isPrivateIpv4(host: string): boolean {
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

function isHexIpv4Mapped(host: string): boolean {
	const match = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
	if (!match) {
		return false;
	}
	const hi = Number.parseInt(match[1]!, 16);
	const lo = Number.parseInt(match[2]!, 16);
	const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
	return isPrivateIpv4(ipv4) || BLOCKED_HOSTS.has(ipv4);
}

export function assertSsrfSafeAssetUrl(url: string): URL {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			'Asset URL is malformed and rejected',
		);
	}

	if (parsed.protocol !== 'https:') {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			'Only https:// asset URLs are permitted',
		);
	}

	const rawHost = parsed.hostname
		.toLowerCase()
		.replace(/^\[/, '')
		.replace(/\]$/, '');
	const host = rawHost.startsWith('::ffff:') ? rawHost.slice(7) : rawHost;
	const isNumericOrHexIp =
		/^\d+$/.test(host) ||
		/^0x[0-9a-f]+$/i.test(host) ||
		/^0[0-7]+\./.test(host);
	const isPrivateIpv6 =
		rawHost.includes(':') &&
		(rawHost.startsWith('fc') ||
			rawHost.startsWith('fd') ||
			rawHost.startsWith('fe80:') ||
			rawHost === '::1' ||
			rawHost === '::' ||
			rawHost.startsWith('::ffff:'));

	if (
		BLOCKED_HOSTS.has(rawHost) ||
		BLOCKED_HOSTS.has(host) ||
		host.endsWith('.local') ||
		host.endsWith('.localhost') ||
		host.endsWith('.internal') ||
		isPrivateIpv4(host) ||
		isHexIpv4Mapped(host) ||
		isNumericOrHexIp ||
		isPrivateIpv6
	) {
		throw new DomainHttpError(
			400,
			'SSRF_BLOCKED',
			`Asset URL targets a blocked host or network: ${parsed.hostname}`,
		);
	}

	return parsed;
}

export function computeAssetCacheKeySha256(params: {
	tenantId: string;
	assetUrl: string;
	byteRangeBytes: number;
	nvmeCacheTier: string;
	expectedHashSha256?: string;
}): string {
	const material = [
		params.tenantId,
		params.assetUrl,
		String(params.byteRangeBytes),
		params.nvmeCacheTier,
		params.expectedHashSha256 ?? 'none',
	].join('|');
	return createHash('sha256').update(material).digest('hex');
}

export function mintSignedR2ProxyUrl(
	assetUrl: string,
	cacheKeySha256: string,
	ttlSeconds: number,
	signingSecret: string,
): {signedR2Url: string; signedUrlExpiresAt: string; signatureHex: string} {
	assertSsrfSafeAssetUrl(assetUrl);

	if (signingSecret.length < 32) {
		throw new DomainHttpError(
			500,
			'INVALID_SIGNING_SECRET',
			'Signing secret must be at least 32 characters',
		);
	}

	const expiresUnix = Math.floor(Date.now() / 1_000) + ttlSeconds;
	const signedUrlExpiresAt = new Date(expiresUnix * 1_000).toISOString();
	const canonicalMessage = `${assetUrl}|${cacheKeySha256}|${expiresUnix}`;
	const signatureHex = createHmac('sha256', signingSecret)
		.update(canonicalMessage)
		.digest('hex');

	const encodedOrigin = encodeURIComponent(assetUrl);
	const signedR2Url = `https://r2-proxy.remotion.internal/r13/${cacheKeySha256}?exp=${expiresUnix}&sig=${signatureHex}&origin=${encodedOrigin}`;

	return {
		signedR2Url,
		signedUrlExpiresAt,
		signatureHex,
	};
}

export function resolveOriginWithMirrorRetry(
	assetUrl: string,
	mirrorUrls: readonly string[],
	simulateOrigin5xx: boolean,
): {selectedOriginUrl: string; mirrorRetriesUsed: number} {
	assertSsrfSafeAssetUrl(assetUrl);
	for (const mirrorUrl of mirrorUrls) {
		assertSsrfSafeAssetUrl(mirrorUrl);
	}

	if (!simulateOrigin5xx) {
		return {
			selectedOriginUrl: assetUrl,
			mirrorRetriesUsed: 0,
		};
	}

	for (let index = 0; index < mirrorUrls.length; index += 1) {
		const candidate = mirrorUrls[index];
		if (candidate) {
			return {
				selectedOriginUrl: candidate,
				mirrorRetriesUsed: index + 1,
			};
		}
	}

	throw new DomainHttpError(
		502,
		'ORIGIN_UNAVAILABLE',
		'Primary origin returned 5xx and no healthy mirror URL is available',
	);
}
