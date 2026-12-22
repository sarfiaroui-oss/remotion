import {generateKeyPairSync, sign, randomUUID} from 'node:crypto';
import {canonicalSha256} from '../../core/database/r09_batch1_store';
import {contractHash} from './typed_mcp_server_tool_schema_contract_schema';
export function issuer() {
	const {publicKey, privateKey} = generateKeyPairSync('ed25519');
	const env = {
		R09_R22_KEYS: JSON.stringify({
			active: publicKey.export({type: 'spki', format: 'pem'}),
		}),
	};
	function issue(
		call: {toolName: string},
		claims: Record<string, unknown> = {},
	) {
		const now = Math.floor(Date.now() / 1000);
		const enc = (obj: unknown) =>
			Buffer.from(JSON.stringify(obj)).toString('base64url');
		const data =
			enc({typ: 'JWT', alg: 'EdDSA', kid: 'active'}) +
			'.' +
			enc({
				iss: 'R22',
				aud: 'R09',
				tenant: 'red',
				sub: 'sam',
				scope: 'tools:' + call.toolName,
				jti: randomUUID(),
				iat: now,
				exp: now + 240,
				request: canonicalSha256(['red', 'sam', contractHash, call]),
				...claims,
			});
		return (
			data +
			'.' +
			sign(null, new TextEncoder().encode(data), privateKey).toString(
				'base64url',
			)
		);
	}
	return {env, issue};
}
