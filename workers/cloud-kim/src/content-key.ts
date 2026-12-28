import type { BoxIdentity } from './box-identity';

const contentKeyInformation = 'internkim agent store content';
const contentKeyBits = 256;

export async function contentKeyOf(identity: BoxIdentity, sealingKey: string): Promise<string> {
	if (identity.publicKeys.encryptionKey !== sealingKey) throw new Error('this Cloud Kim does not hold the company key yet');
	const companyKey = await crypto.subtle.importKey('raw', Uint8Array.fromBase64(identity.encryptionKey, { alphabet: 'base64url' }), 'HKDF', false, ['deriveBits']);
	const derived = await crypto.subtle.deriveBits(
		{ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode(contentKeyInformation) },
		companyKey,
		contentKeyBits
	);
	return new Uint8Array(derived).toBase64();
}
