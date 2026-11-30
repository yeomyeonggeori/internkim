import { describe, expect, test } from 'bun:test';
import { x25519 } from '@noble/curves/ed25519.js';
import { readFileSync } from 'node:fs';
import type { SealedSecret } from '../../../src/lib/company/box';
import { openCompanyKeySeal, passkeyRecipientOf, sealCompanyKeyToBox } from '../../../src/lib/company/company-key-seal';
import { base64URLOf, boxSealingSuite, bytesOfBase64URL, companyKeyPurpose, openSealed, sealBytesTo } from '../../../src/lib/company/seal-to-box';

const companyID = '00000000-0000-4000-8000-00000000000a';

type CompanyKeyFixture = { companyKey: string; sealingKey: string; boxSecretKey: string; companyID: string; sealed: SealedSecret };

function companyKeyFixture(): CompanyKeyFixture {
	return JSON.parse(readFileSync(new URL('../../../../internal/box/testdata/sealed-company-key.json', import.meta.url), 'utf8'));
}

function aPrfOutput(): Uint8Array {
	return crypto.getRandomValues(new Uint8Array(32));
}

async function sealedToPasskey(companyKey: Uint8Array, recipient: string): Promise<SealedSecret> {
	return sealBytesTo(companyKey, recipient, companyKeyPurpose(companyID, recipient));
}

describe('the company key a passkey keeps', () => {
	test('one PRF output always derives the same recipient, and another output another', async () => {
		const output = aPrfOutput();

		const first = await passkeyRecipientOf(output);
		const again = await passkeyRecipientOf(output);
		const other = await passkeyRecipientOf(aPrfOutput());

		expect(first.recipient).toBe(again.recipient);
		expect(first.recipient).not.toBe(other.recipient);
		expect(bytesOfBase64URL(first.recipient)).toHaveLength(32);
	});

	test('the passkey opens what a box sealed to its recipient, and no other passkey does', async () => {
		const companyKey = x25519.utils.randomSecretKey();
		const output = aPrfOutput();
		const sealed = await sealedToPasskey(companyKey, (await passkeyRecipientOf(output)).recipient);

		expect(await openCompanyKeySeal(await passkeyRecipientOf(output), sealed, companyID)).toEqual(companyKey);
		await expect(openCompanyKeySeal(await passkeyRecipientOf(aPrfOutput()), sealed, companyID)).rejects.toThrow();
	});

	test('a seal made for one company does not open for another', async () => {
		const passkey = await passkeyRecipientOf(aPrfOutput());
		const sealed = await sealedToPasskey(x25519.utils.randomSecretKey(), passkey.recipient);

		await expect(openCompanyKeySeal(passkey, sealed, '00000000-0000-4000-8000-00000000000c')).rejects.toThrow();
	});

	test('the box a browser hands the unsealed key to opens it for the company key purpose', async () => {
		const companyKey = x25519.utils.randomSecretKey();
		const boxSecretKey = x25519.utils.randomSecretKey();
		const box = { companyID, encryptionKey: base64URLOf(x25519.getPublicKey(boxSecretKey)) };

		const sealed = await sealCompanyKeyToBox(companyKey, box);

		const boxKey = await boxSealingSuite.kem.importKey('raw', new Uint8Array(boxSecretKey).buffer, false);
		expect(await openSealed(boxKey, sealed, companyKeyPurpose(companyID, box.encryptionKey))).toEqual(companyKey);
	});

	test('the company key the box side seals and opens in its tests opens here for the same purpose', async () => {
		const fixture = companyKeyFixture();
		const boxKey = await boxSealingSuite.kem.importKey('raw', bytesOfBase64URL(fixture.boxSecretKey).buffer, false);

		const opened = await openSealed(boxKey, fixture.sealed, companyKeyPurpose(fixture.companyID, fixture.sealed.recipient));

		expect(base64URLOf(opened)).toBe(fixture.companyKey);
		expect(base64URLOf(x25519.getPublicKey(opened))).toBe(fixture.sealingKey);
	});
});
