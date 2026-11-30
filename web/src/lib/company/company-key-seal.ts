import { z } from 'zod';
import { boxKeySchema, sealedSecretSchema, type SealedSecret } from './box';
import { base64URLOf, boxSealingSuite, companyKeyPurpose, openSealed, sealBytesTo } from './seal-to-box';

export const companyKeySealPrfSalt = new TextEncoder().encode('internkim-company-key-seal-prf-v1');

export const passkeyCredentialSchema = z.string().regex(/^[A-Za-z0-9_-]{16,1400}$/);

export const companyKeySealRequestSchema = z.object({
	recipient: boxKeySchema,
	credentialID: passkeyCredentialSchema
}).strict();

export type CompanyKeySealRequest = z.infer<typeof companyKeySealRequestSchema>;

export const companyKeySealSchema = z.object({
	recipient: boxKeySchema,
	credentialID: passkeyCredentialSchema,
	sealed: sealedSecretSchema.nullable(),
	askedAt: z.string(),
	sealedAt: z.string().nullable()
}).strict();

export type CompanyKeySeal = z.infer<typeof companyKeySealSchema>;

export const companyKeyHandingSchema = z.object({
	publicKey: boxKeySchema,
	sealed: sealedSecretSchema
}).strict();

export type CompanyKeyHanding = z.infer<typeof companyKeyHandingSchema>;

export type PasskeyRecipient = { keyPair: CryptoKeyPair; recipient: string };

export async function passkeyRecipientOf(prfOutput: Uint8Array): Promise<PasskeyRecipient> {
	const keyPair = await boxSealingSuite.kem.deriveKeyPair(new Uint8Array(prfOutput));
	const recipient = base64URLOf(new Uint8Array(await boxSealingSuite.kem.serializePublicKey(keyPair.publicKey)));
	return { keyPair, recipient };
}

export function openCompanyKeySeal(passkey: PasskeyRecipient, sealed: SealedSecret, companyID: string): Promise<Uint8Array> {
	return openSealed(passkey.keyPair, sealed, companyKeyPurpose(companyID, passkey.recipient));
}

export function sealCompanyKeyToBox(companyKey: Uint8Array, box: { companyID: string; encryptionKey: string }): Promise<SealedSecret> {
	return sealBytesTo(companyKey, box.encryptionKey, companyKeyPurpose(box.companyID, box.encryptionKey));
}
