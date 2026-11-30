import { z } from 'zod';
import { companyBoxesSchema, type CompanyBoxes, type ConnectedBox } from '$lib/company/box';
import {
	companyKeySealPrfSalt,
	companyKeySealSchema,
	openCompanyKeySeal,
	passkeyRecipientOf,
	sealCompanyKeyToBox,
	type CompanyKeySeal
} from '$lib/company/company-key-seal';
import { derivePasskeyOutput, registerPasskeyOutput, registeredPasskeyCredential, type PasskeyOutput } from '$lib/passkey-prf';
import { supabase } from '$lib/supabase';
import { askCompanyRoute } from './host-setup-client';

const sealsAnswerSchema = z.object({ seals: z.array(companyKeySealSchema) }).strict();

export async function fetchCompanyKeySeals(): Promise<CompanyKeySeal[]> {
	return sealsAnswerSchema.parse(await askCompanyRoute('/api/company/box/company-key', 'GET')).seals;
}

export async function keepCompanyKeyUnderPasskey(): Promise<CompanyKeySeal[]> {
	const credentialID = registeredPasskeyCredential();
	const passkey = credentialID
		? await derivePasskeyOutput(companyKeySealPrfSalt, credentialID)
		: await registerPasskeyOfTheSignedIn();
	const { recipient } = await passkeyRecipientOf(passkey.output);
	const asked = { recipient, credentialID: passkey.credentialID };
	return sealsAnswerSchema.parse(await askCompanyRoute('/api/company/box/company-key', 'POST', asked)).seals;
}

async function registerPasskeyOfTheSignedIn(): Promise<PasskeyOutput> {
	const { data } = await supabase().auth.getSession();
	const email = data.session?.user.email;
	if (!email) throw new Error('sign in first');
	return registerPasskeyOutput(email, email, companyKeySealPrfSalt);
}

export async function unsealCompanyKeyFor(box: ConnectedBox, seal: CompanyKeySeal): Promise<CompanyBoxes> {
	if (!seal.sealed) throw new Error('no box has sealed the company key to this passkey yet');
	const passkey = await derivePasskeyOutput(companyKeySealPrfSalt, seal.credentialID);
	const recipient = await passkeyRecipientOf(passkey.output);
	if (recipient.recipient !== seal.recipient) throw new Error('this passkey is not the one the company key was sealed to');
	const companyKey = await openCompanyKeySeal(recipient, seal.sealed, box.companyID);
	const sealed = await sealCompanyKeyToBox(companyKey, box);
	companyKey.fill(0);
	return companyBoxesSchema.parse(await askCompanyRoute('/api/company/box/company-key', 'PUT', { publicKey: box.publicKey, sealed }));
}
