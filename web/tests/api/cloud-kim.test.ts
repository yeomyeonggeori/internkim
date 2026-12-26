import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { x25519 } from '@noble/curves/ed25519.js';
import { base64URLOf } from '../../src/lib/company/seal-to-box';
import { announceBox, boxOfPublicKey, BoxRefused, claimBox, companyBoxesOf, keepSealedCompanyKeys, verifyBoxCode } from '../../src/lib/server/box';
import { removeCloudKim, startCloudKim, type CloudKimBinding } from '../../src/lib/server/cloud-kim';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { projectURL, serviceRoleKey } from '../support/supabase-environment';

const client = controlPlane({ projectURL, serviceRoleKey });
const stamp = Date.now();
let companyID = '';

type BoxKeys = { publicKey: string; encryptionKey: string };

function boxKeys(): BoxKeys {
	return {
		publicKey: base64URLOf(crypto.getRandomValues(new Uint8Array(32))),
		encryptionKey: base64URLOf(x25519.getPublicKey(x25519.utils.randomSecretKey()))
	};
}

function computersInTheCloud(): CloudKimBinding & { keys: BoxKeys; running: Set<string> } {
	const keys = boxKeys();
	const running = new Set<string>();
	return {
		keys,
		running,
		publicKeysOf: async () => keys,
		keepComputerOf: async (id) => void running.add(id),
		removeComputerOf: async (id) => void running.delete(id)
	};
}

async function offerCloudKim(): Promise<void> {
	const { error } = await client.from('cloud_kim').insert({ company_id: companyID });
	if (error) throw new Error(error.message);
}

async function connectKimMini(): Promise<BoxKeys> {
	const keys = boxKeys();
	const announced = await announceBox(client, { ...keys, publicAddress: '198.51.100.7', wantsPairingCode: true });
	if (announced.isClaimed || !announced.pairingCode) throw new Error('an empty box is given a code');
	const { ticket } = await verifyBoxCode(client, companyID, keys.publicKey, announced.pairingCode);
	await claimBox(client, companyID, keys.publicKey, ticket, 'add');
	return keys;
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Cloud Kim', slug: `cloud-kim-${stamp}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`cloud-kim-${stamp}@example.test`
	);
	companyID = provisioned.companyID;
}, 60_000);

afterAll(async () => {
	await client.from('company').delete().eq('id', companyID);
}, 60_000);

describe('a company runs its box in our cloud', () => {
	const computers = computersInTheCloud();

	test('only once it was offered', async () => {
		expect((await companyBoxesOf(client, companyID)).offersCloudKim).toBe(false);
		await expect(startCloudKim(client, computers, companyID)).rejects.toBeInstanceOf(BoxRefused);
		expect(computers.running.size).toBe(0);

		await offerCloudKim();
		expect((await companyBoxesOf(client, companyID)).offersCloudKim).toBe(true);
	});

	test('starting it connects its box to the company, and starting it again changes nothing', async () => {
		await startCloudKim(client, computers, companyID);
		await startCloudKim(client, computers, companyID);

		const { boxes, offersCloudKim } = await companyBoxesOf(client, companyID);
		expect(boxes).toMatchObject([{ publicKey: computers.keys.publicKey, isCloudKim: true, holdsCompanyKey: true }]);
		expect(offersCloudKim).toBe(false);
		expect([...computers.running]).toEqual([companyID]);
	});

	test('it is not removed while nothing else holds the company key', async () => {
		const kimMini = await connectKimMini();
		await expect(removeCloudKim(client, computers, companyID)).rejects.toThrow('only Cloud Kim holds the company key');
		expect(computers.running.has(companyID)).toBe(true);
		expect(await boxOfPublicKey(client, computers.keys.publicKey)).not.toBeNull();

		const holder = await boxOfPublicKey(client, computers.keys.publicKey);
		if (!holder) throw new Error('Cloud Kim holds the company');
		await keepSealedCompanyKeys(client, holder, [
			{ version: 1, recipient: kimMini.encryptionKey, enc: kimMini.encryptionKey, ciphertext: 'c2VhbGVk' }
		]);
		await removeCloudKim(client, computers, companyID);

		const { boxes, offersCloudKim } = await companyBoxesOf(client, companyID);
		expect(boxes).toMatchObject([{ publicKey: kimMini.publicKey, isCloudKim: false }]);
		expect(offersCloudKim).toBe(true);
		expect(computers.running.size).toBe(0);
	});

	test('a company that runs none has none to remove', async () => {
		await expect(removeCloudKim(client, computers, companyID)).rejects.toThrow('runs no Cloud Kim');
	});
});
