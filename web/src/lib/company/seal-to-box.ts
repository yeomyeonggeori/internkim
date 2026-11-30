import { Aes256Gcm, CipherSuite, HkdfSha256 } from '@hpke/core';
import { DhkemX25519HkdfSha256 } from '@hpke/dhkem-x25519';
import { sealedSecretVersion, type SealedSecret, type WifiNetwork } from './box';

export const modelKeySealInformation = 'internkim model key';

export const wifiNetworkSealInformation = 'internkim wifi network';

export const adminPasswordSealInformation = 'internkim admin password';

export const companyKeySealInformation = 'internkim company key';

export const boxSealingSuite = new CipherSuite({
	kem: new DhkemX25519HkdfSha256(),
	kdf: new HkdfSha256(),
	aead: new Aes256Gcm()
});

export type SealPurpose = {
	information: string;
	additionalData: string;
};

export function base64URLOf(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function bytesOfBase64URL(encoded: string): Uint8Array<ArrayBuffer> {
	const padded = encoded.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=');
	return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

export function additionalDataOf(...parts: string[]): string {
	return parts.map((part) => `${new TextEncoder().encode(part).length}:${part}`).join('');
}

export function sealToBox(plaintext: string, boxEncryptionKey: string, purpose: SealPurpose): Promise<SealedSecret> {
	return sealBytesTo(new TextEncoder().encode(plaintext), boxEncryptionKey, purpose);
}

export async function sealBytesTo(plaintext: Uint8Array, boxEncryptionKey: string, purpose: SealPurpose): Promise<SealedSecret> {
	const recipientPublicKey = await boxSealingSuite.kem.deserializePublicKey(bytesOfBase64URL(boxEncryptionKey));
	const sealed = await boxSealingSuite.seal(
		{ recipientPublicKey, info: new TextEncoder().encode(purpose.information) },
		new Uint8Array(plaintext),
		new TextEncoder().encode(purpose.additionalData)
	);
	return {
		version: sealedSecretVersion,
		recipient: boxEncryptionKey,
		enc: base64URLOf(new Uint8Array(sealed.enc)),
		ciphertext: base64URLOf(new Uint8Array(sealed.ct))
	};
}

export function modelKeyPurpose(companyID: string, boxEncryptionKey: string): SealPurpose {
	return {
		information: modelKeySealInformation,
		additionalData: additionalDataOf(companyID, boxEncryptionKey, 'model-key')
	};
}

export function sealModelKey(
	modelKey: string,
	box: { companyID: string; encryptionKey: string }
): Promise<SealedSecret> {
	return sealToBox(modelKey, box.encryptionKey, modelKeyPurpose(box.companyID, box.encryptionKey));
}

export function wifiNetworkPurpose(companyID: string, boxEncryptionKey: string, requestID: string): SealPurpose {
	return {
		information: wifiNetworkSealInformation,
		additionalData: additionalDataOf(companyID, boxEncryptionKey, 'wifi', requestID)
	};
}

export function sealWifiNetwork(
	network: WifiNetwork,
	box: { companyID: string; encryptionKey: string },
	requestID: string
): Promise<SealedSecret> {
	return sealToBox(
		JSON.stringify(network),
		box.encryptionKey,
		wifiNetworkPurpose(box.companyID, box.encryptionKey, requestID)
	);
}

export function adminPasswordPurpose(companyID: string, boxEncryptionKey: string, settingID: string): SealPurpose {
	return {
		information: adminPasswordSealInformation,
		additionalData: additionalDataOf(companyID, boxEncryptionKey, 'admin-password', settingID)
	};
}

export function sealAdminPassword(
	password: string,
	box: { companyID: string; encryptionKey: string },
	settingID: string
): Promise<SealedSecret> {
	return sealToBox(password, box.encryptionKey, adminPasswordPurpose(box.companyID, box.encryptionKey, settingID));
}

export function companyKeyPurpose(companyID: string, recipientEncryptionKey: string): SealPurpose {
	return {
		information: companyKeySealInformation,
		additionalData: additionalDataOf(companyID, recipientEncryptionKey, 'company-key')
	};
}

export async function openSealed(recipientKey: CryptoKeyPair | CryptoKey, sealed: SealedSecret, purpose: SealPurpose): Promise<Uint8Array> {
	const opened = await boxSealingSuite.open(
		{ recipientKey, enc: bytesOfBase64URL(sealed.enc), info: new TextEncoder().encode(purpose.information) },
		bytesOfBase64URL(sealed.ciphertext),
		new TextEncoder().encode(purpose.additionalData)
	);
	return new Uint8Array(opened);
}
