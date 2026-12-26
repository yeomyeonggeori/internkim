import type { BoxIdentity } from './box-identity';

const audience = 'internkim-box';
const lifetimeSeconds = 60;

export async function boxAssertionOf({ signingSeed, publicKeys }: BoxIdentity, now: number): Promise<string> {
	const issuer = publicKeys.publicKey;
	const signingKey = await crypto.subtle.importKey(
		'jwk',
		{ kty: 'OKP', crv: 'Ed25519', d: signingSeed, x: issuer },
		'Ed25519',
		false,
		['sign']
	);
	const issuedAt = Math.floor(now / 1000);
	const claims = { iss: issuer, aud: audience, iat: issuedAt, exp: issuedAt + lifetimeSeconds };
	const signed = `${encoded({ alg: 'EdDSA', typ: 'JWT' })}.${encoded(claims)}`;
	const signature = await crypto.subtle.sign('Ed25519', signingKey, new TextEncoder().encode(signed));
	return `${signed}.${new Uint8Array(signature).toBase64({ alphabet: 'base64url', omitPadding: true })}`;
}

function encoded(document: object): string {
	return new TextEncoder().encode(JSON.stringify(document)).toBase64({ alphabet: 'base64url', omitPadding: true });
}
