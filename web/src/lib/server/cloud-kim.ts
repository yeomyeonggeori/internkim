import type { SupabaseClient } from '@supabase/supabase-js';
import {
	announceBox,
	BoxRefused,
	boxesOfCompany,
	claimBox,
	holdsCompanyKey,
	keyringOf,
	releaseBox,
	verifyBoxCode
} from './box';
import { cloudKimOfferOf } from './cloud-kim-offer';

export type CloudKimBinding = {
	publicKeysOf: (companyID: string) => Promise<{ publicKey: string; encryptionKey: string }>;
	keepComputerOf: (companyID: string) => Promise<void>;
	removeComputerOf: (companyID: string) => Promise<void>;
};

const cloudKimHostName = 'cloud-kim';
const cloudKimAddress = 'cloud-kim';

export function cloudKimBindingOf(platformEnvironment: unknown): CloudKimBinding | null {
	const held = (platformEnvironment ?? {}) as { CLOUD_KIM?: CloudKimBinding };
	return held.CLOUD_KIM ?? null;
}

export async function startCloudKim(client: SupabaseClient, computers: CloudKimBinding, companyID: string): Promise<void> {
	if (!(await cloudKimOfferOf(client, companyID))) throw new BoxRefused('Cloud Kim is not open to this company', 409);
	const { publicKey, encryptionKey } = await computers.publicKeysOf(companyID);
	await claimForCompany(client, companyID, { publicKey, encryptionKey });
	await recordCloudKim(client, companyID, { box_key: publicKey, started_at: new Date().toISOString() });
	await computers.keepComputerOf(companyID);
}

export async function removeCloudKim(client: SupabaseClient, computers: CloudKimBinding, companyID: string): Promise<void> {
	const boxKey = (await cloudKimOfferOf(client, companyID))?.boxKey;
	if (!boxKey) throw new BoxRefused('this company runs no Cloud Kim', 404);
	if (!(await isCompanyKeyKeptWithout(client, companyID, boxKey))) {
		throw new BoxRefused('only Cloud Kim holds the company key; connect another box or keep the key with a passkey first', 409);
	}
	await computers.removeComputerOf(companyID);
	await releaseBox(client, companyID, boxKey);
	await recordCloudKim(client, companyID, { box_key: null, started_at: null });
}

async function claimForCompany(
	client: SupabaseClient,
	companyID: string,
	box: { publicKey: string; encryptionKey: string }
): Promise<void> {
	const announced = await announceBox(client, {
		...box,
		publicAddress: cloudKimAddress,
		wantsPairingCode: true,
		hostName: cloudKimHostName
	});
	if (announced.isClaimed) return;
	if (!announced.pairingCode) throw new Error(`the Cloud Kim of ${companyID} was given no pairing code`);
	const { ticket } = await verifyBoxCode(client, companyID, box.publicKey, announced.pairingCode);
	await claimBox(client, companyID, box.publicKey, ticket, 'add');
}

async function isCompanyKeyKeptWithout(client: SupabaseClient, companyID: string, boxKey: string): Promise<boolean> {
	const [boxes, keyring] = await Promise.all([boxesOfCompany(client, companyID), keyringOf(client, companyID)]);
	if (boxes.some((box) => box.publicKey !== boxKey && holdsCompanyKey(box, keyring))) return true;
	const { count, error } = await client
		.from('company_key_seal')
		.select('recipient', { count: 'exact', head: true })
		.eq('company_id', companyID)
		.not('sealed', 'is', null);
	if (error) throw new Error(`company key seals of ${companyID}: ${error.message}`);
	return (count ?? 0) > 0;
}

async function recordCloudKim(
	client: SupabaseClient,
	companyID: string,
	computer: { box_key: string | null; started_at: string | null }
): Promise<void> {
	const { error } = await client.from('cloud_kim').update(computer).eq('company_id', companyID);
	if (error) throw new Error(`cloud kim of ${companyID}: ${error.message}`);
}
