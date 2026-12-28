export type BoxIdentity = {
	signingSeed: string;
	encryptionKey: string;
	publicKeys: BoxPublicKeys;
};

export type BoxPublicKeys = {
	publicKey: string;
	encryptionKey: string;
};

export type IdentityStorage = {
	get<Value>(key: string): Promise<Value | undefined>;
	put<Value>(key: string, value: Value): Promise<void>;
};

type KeyPair = { privateKey: string; publicKey: string };

export async function freshBoxIdentity(): Promise<BoxIdentity> {
	const [signing, encryption] = await Promise.all([
		crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']).then(encodedKeyPair),
		crypto.subtle.generateKey('X25519', true, ['deriveBits']).then(encodedKeyPair)
	]);
	return {
		signingSeed: signing.privateKey,
		encryptionKey: encryption.privateKey,
		publicKeys: { publicKey: signing.publicKey, encryptionKey: encryption.publicKey }
	};
}

export function identityDocumentOf({ signingSeed, encryptionKey }: BoxIdentity): string {
	return JSON.stringify({ signingSeed, encryptionKey });
}

async function encodedKeyPair(generated: CryptoKey | CryptoKeyPair): Promise<KeyPair> {
	if (!('privateKey' in generated)) throw new Error('the box keys are drawn as key pairs');
	const exported = await crypto.subtle.exportKey('jwk', generated.privateKey);
	if (!('d' in exported) || !exported.d || !exported.x) throw new Error('a box key exported without its two halves');
	return { privateKey: exported.d, publicKey: exported.x };
}

export async function keptBoxIdentity(storage: IdentityStorage): Promise<BoxIdentity> {
	const kept = await storage.get<BoxIdentity>('identity');
	if (kept) return kept;
	const drawn = await freshBoxIdentity();
	await storage.put('identity', drawn);
	return drawn;
}
