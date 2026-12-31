import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { z } from 'zod';
import { SignJWT, decodeJwt, exportJWK, generateKeyPair } from 'jose';
import { x25519 } from '@noble/curves/ed25519.js';
import { base64URLOf } from '../../src/lib/company/seal-to-box';
import { pairingPageAddressSchema } from '../../src/lib/company/box';
import { companyComputerName } from '../../src/lib/company/host-setup';
import {
	announceBox,
	boxAssertionAudience,
	boxKeyOfAssertion,
	boxOfPublicKey,
	BoxRefused,
	aimTheOtherBoxesAt,
	boxSessionFor,
	type ClaimIntent,
	claimBox,
	claimBoxWithConnectionFile,
	verifyBoxCode,
	companyBoxesOf,
	keepSealedCompanyKeys,
	handCompanyKeyToBox,
	emptyBoxesAt,
	forgetSealedModelKey,
	keepSealedModelKey,
	placeBox,
	newestKeptBackupAt,
	releaseBox,
	releaseBoxOfKey,
	takeTheCompanyIfItsHolderStopped
} from '../../src/lib/server/box';
import { keptModelKeyReport } from '../../../supabase/functions/_shared/model-key-report';
import { pendingWifiChangeOf, recordNearbyNetworks, reportWifiOutcome, requestWifiChange, wifiChangeStatusFor } from '../../src/lib/server/box-wifi';
import { askForCompanyKeySeal, companyKeySealsOf } from '../../src/lib/server/box-company-key-seal';
import { handedOnKeysSchema } from '../../src/lib/server/box-company-key-earlier-releases';
import { reportBoxShare, sessionWithWhatEarlierHostsRead } from '../../src/lib/server/box-wire-for-earlier-hosts';
import { adminPasswordStatusFor, noteAdminAccount, pendingAdminPasswordOf, reportAdminPasswordOutcome, requestAdminPassword } from '../../src/lib/server/box-admin-password';
import {
	asMember,
	controlPlane,
	hostAddressOf,
	issueAgentKey,
	provisionCompany,
	sessionForHost,
	sessionForMember
} from '../../src/lib/server/control-plane';
import { recordTokenFor } from '../../src/lib/server/record-token';
import { followTheWholeLogOn, theHolderWroteNothingForAMinute } from '../support/a-ready-follower';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const networkHookTimeout = 60_000;
const credentials = { projectURL, publishableKey, serviceRoleKey, signingKey };
const client = controlPlane(credentials);
const stamp = Date.now();
const officeAddress = `198.51.100.${stamp % 200}`;
const neighbourAddress = `203.0.113.${stamp % 200}`;
const documentationPrefix = `2001:db8:${(stamp % 0xffff).toString(16)}`;
const boxIPv6Address = `${documentationPrefix}:1:ba27:ebff:fe12:3456`;
const officeBrowserIPv6Address = `${documentationPrefix}:1:1c2d:3e4f:5a6b:7c8d`;
const neighbourBrowserIPv6Address = `${documentationPrefix}:2:1c2d:3e4f:5a6b:7c8d`;
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey,
	GATEWAY_URL: 'https://gateway.example.test'
};

mock.module('$env/dynamic/private', () => ({ env: environment }));

const { callingAgent } = await import('../../src/lib/server/agent-request');
const appURL = 'https://intern.example.test';
const companyIDs: string[] = [];
let companyID = '';
let adminMemberID = '';

type Box = { publicKey: string; encryptionKey: string; sign: (claims?: Partial<AssertionClaims>) => Promise<string> };
type AssertionClaims = { issuer: string; audience: string; issuedAt: number; expiresAt: number };

async function aBox(): Promise<Box> {
	const { privateKey, publicKey } = await generateKeyPair('EdDSA', { crv: 'Ed25519' });
	const { x } = await exportJWK(publicKey);
	if (!x) throw new Error('an Ed25519 key exports its public half as x');
	const encryptionKey = base64URLOf(x25519.getPublicKey(x25519.utils.randomSecretKey()));
	const sign = (claims: Partial<AssertionClaims> = {}) => {
		const now = Math.floor(Date.now() / 1000);
		return new SignJWT({})
			.setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
			.setIssuer(claims.issuer ?? x)
			.setAudience(claims.audience ?? boxAssertionAudience)
			.setIssuedAt(claims.issuedAt ?? now)
			.setExpirationTime(claims.expiresAt ?? now + 60)
			.sign(privateKey);
	};
	return { publicKey: x, encryptionKey, sign };
}

async function aCompany(label: string) {
	const provisioned = await provisionCompany(
		client,
		{ name: `Box ${label}`, slug: `box-${label}-${stamp}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`box-${label}-${stamp}-admin@example.test`
	);
	companyIDs.push(provisioned.companyID);
	return provisioned;
}

async function claimWithCode(
	claimingCompanyID: string,
	publicKey: string,
	code: string,
	intent: ClaimIntent = 'replace'
): Promise<boolean> {
	const { ticket } = await verifyBoxCode(client, claimingCompanyID, publicKey, code);
	await claimBox(client, claimingCompanyID, publicKey, ticket, intent);
	return (await holderOf(claimingCompanyID)) === publicKey;
}

async function holderOf(heldCompanyID: string): Promise<string | null> {
	const { data, error } = await client.from('company_lease').select('holder_key').eq('company_id', heldCompanyID).maybeSingle();
	if (error) throw new Error(`lease of ${heldCompanyID}: ${error.message}`);
	return z.object({ holder_key: z.string().nullable() }).nullable().parse(data)?.holder_key ?? null;
}

async function connectedBox(holdingCompanyID: string, publicKey: string) {
	return (await companyBoxesOf(client, holdingCompanyID)).boxes.find((box) => box.publicKey === publicKey) ?? null;
}

async function listedAt(address: string): Promise<string[]> {
	return (await emptyBoxesAt(client, address)).map((listed) => listed.publicKey);
}

async function announcedCode(box: Box, address = officeAddress): Promise<string> {
	const announced = await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: address, wantsPairingCode: true });
	if (announced.isClaimed || !announced.pairingCode) throw new Error('an empty box that asks for a code is given one');
	return announced.pairingCode;
}

function requestBearing(token: string): Request {
	return new Request('https://intern.example.test/api/agent/member', { headers: { authorization: `Bearer ${token}` } });
}

beforeAll(async () => {
	const provisioned = await aCompany('ours');
	companyID = provisioned.companyID;
	adminMemberID = provisioned.adminMemberID;
	const { data } = await client.from('member').select('email').eq('id', adminMemberID).single();
	const account = await client.auth.admin.createUser({ email: data?.email ?? '', email_confirm: true });
	if (account.error) throw new Error(account.error.message);
	await client.from('member').update({ status: 'active', user_id: account.data.user.id }).eq('id', adminMemberID);
}, networkHookTimeout);

async function anAdministratorOf(label: string) {
	const provisioned = await aCompany(label);
	const { data } = await client.from('member').select('email').eq('id', provisioned.adminMemberID).single();
	const account = await client.auth.admin.createUser({ email: data?.email ?? '', email_confirm: true });
	if (account.error) throw new Error(account.error.message);
	await client.from('member').update({ status: 'active', user_id: account.data.user.id }).eq('id', provisioned.adminMemberID);
	const memberSession = await sessionForMember(credentials, provisioned.adminMemberID);
	const member = {
		caller: asMember({ projectURL, publishableKey }, memberSession.accessToken),
		companyID: provisioned.companyID,
		memberID: provisioned.adminMemberID
	};
	return { companyID: provisioned.companyID, member };
}

function aPasskeyRecipient(): string {
	return base64URLOf(x25519.getPublicKey(x25519.utils.randomSecretKey()));
}

function sealedTo(recipient: string) {
	return { version: 1 as const, recipient, enc: recipient, ciphertext: 'a2V5' };
}

async function clearRefusalsOf(refusedCompanyID: string): Promise<void> {
	await client.from('box_pairing_refusal').delete().eq('company_id', refusedCompanyID);
}

afterAll(async () => {
	await client.from('empty_box').delete().in('public_address', [officeAddress, neighbourAddress, boxIPv6Address]);
	for (const heldCompanyID of companyIDs) {
		const { data: members } = await client.from('member').select('user_id').eq('company_id', heldCompanyID);
		await client.from('company').delete().eq('id', heldCompanyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

describe('a box proves itself with the key it names', () => {
	test('an assertion signed by the named key answers that key', async () => {
		const box = await aBox();
		expect(await boxKeyOfAssertion(await box.sign())).toBe(box.publicKey);
	});

	test('an assertion naming someone else’s key is refused', async () => {
		const box = await aBox();
		const other = await aBox();
		expect(await boxKeyOfAssertion(await box.sign({ issuer: other.publicKey }))).toBeNull();
	});

	test('an old assertion is refused even before it expires', async () => {
		const box = await aBox();
		const now = Math.floor(Date.now() / 1000);
		expect(await boxKeyOfAssertion(await box.sign({ issuedAt: now - 300, expiresAt: now + 300 }))).toBeNull();
	});

	test('an assertion meant for something else is refused', async () => {
		const box = await aBox();
		expect(await boxKeyOfAssertion(await box.sign({ audience: 'something-else' }))).toBeNull();
	});

	test('something that is not an assertion is refused', async () => {
		expect(await boxKeyOfAssertion('not-a-token')).toBeNull();
		expect(await boxKeyOfAssertion('')).toBeNull();
	});
});

describe('connecting an empty box', () => {
	test('a box says where on its own network it shows its code, and only an address there', async () => {
		const box = await aBox();
		const pairingPageAddresses = ['http://kimmini.local:18088/', 'http://192.168.0.23:18088/'];
		await announceBox(client, {
			publicKey: box.publicKey,
			encryptionKey: box.encryptionKey,
			publicAddress: officeAddress,
			wantsPairingCode: true,
			hostName: 'kimmini',
			pairingPageAddresses
		});

		const listed = (await emptyBoxesAt(client, officeAddress)).find((empty) => empty.publicKey === box.publicKey);
		expect(listed).toMatchObject({ hostName: 'kimmini', pairingPageAddresses });
		expect(pairingPageAddressSchema.safeParse('https://phishing.example.test/').success).toBe(false);
		expect(pairingPageAddressSchema.safeParse('http://8.8.8.8:18088/').success).toBe(false);
	});

	test('an announced box is listed only at the address it announced from', async () => {
		const box = await aBox();
		expect(await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false })).toMatchObject({ isClaimed: false });

		expect((await emptyBoxesAt(client, officeAddress)).map((listed) => listed.publicKey)).toContain(box.publicKey);
		expect((await emptyBoxesAt(client, neighbourAddress)).map((listed) => listed.publicKey)).not.toContain(box.publicKey);
	});

	test('a box is listed to a browser on its own IPv6 network, where every device has an address of its own', async () => {
		const box = await aBox();
		await announcedCode(box, boxIPv6Address);

		expect(await listedAt(officeBrowserIPv6Address)).toContain(box.publicKey);
	});

	test('a box is not listed to a browser on another IPv6 network', async () => {
		const box = await aBox();
		await announcedCode(box, boxIPv6Address);

		expect(await listedAt(neighbourBrowserIPv6Address)).not.toContain(box.publicKey);
	});

	test('a box that announces over IPv4 and IPv6 is listed to a browser that arrives over either', async () => {
		const box = await aBox();
		await announcedCode(box, officeAddress);
		await announcedCode(box, boxIPv6Address);

		expect(await listedAt(officeAddress)).toContain(box.publicKey);
		expect(await listedAt(officeBrowserIPv6Address)).toContain(box.publicKey);
	});

	test('a box that stopped announcing drops out of the list', async () => {
		const box = await aBox();
		await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false });
		const later = new Date(Date.now() + 11 * 60 * 1000);

		expect((await emptyBoxesAt(client, officeAddress, later)).map((listed) => listed.publicKey)).not.toContain(box.publicKey);
	});

	test('a right code claims nothing until the administrator confirms, and is not counted as a guess', async () => {
		const box = await aBox();
		const code = await announcedCode(box);

		const verified = await verifyBoxCode(client, companyID, box.publicKey, code);

		expect(verified).toMatchObject({ publicKey: box.publicKey, publicAddress: officeAddress });
		expect(await connectedBox(companyID, box.publicKey)).toBeNull();
		expect((await emptyBoxesAt(client, officeAddress)).map((listed) => listed.publicKey)).toContain(box.publicKey);
		const { count } = await client
			.from('box_pairing_refusal')
			.select('*', { count: 'exact', head: true })
			.eq('company_id', companyID);
		expect(count).toBe(0);

		await expect(claimBox(client, companyID, box.publicKey, code, 'replace')).rejects.toBeInstanceOf(BoxRefused);
		await expect(verifyBoxCode(client, companyID, box.publicKey, code)).rejects.toBeInstanceOf(BoxRefused);
		await claimBox(client, companyID, box.publicKey, verified.ticket, 'replace');
		expect((await connectedBox(companyID, box.publicKey))?.publicKey).toBe(box.publicKey);
		await expect(claimBox(client, companyID, box.publicKey, verified.ticket, 'replace')).rejects.toBeInstanceOf(BoxRefused);
		await clearRefusalsOf(companyID);
	});

	test('a box is given a short code, keeps it while it lives, and gets a new one when it asks', async () => {
		const box = await aBox();
		const first = await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false });
		if (first.isClaimed || !first.pairingCode || !first.pairingCodeExpiresAt) throw new Error('a new box is given a code');

		expect(first.pairingCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
		expect(Date.parse(first.pairingCodeExpiresAt) - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000);
		expect(await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false })).toEqual({ isClaimed: false });

		const asked = await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: true });
		if (asked.isClaimed || !asked.pairingCode) throw new Error('a box that asks for a code is given one');
		expect(asked.pairingCode).not.toBe(first.pairingCode);
	});

	test('the record keeps the hash of the code, never the code', async () => {
		const box = await aBox();
		const code = await announcedCode(box);
		const { data } = await client.from('empty_box').select('*').eq('public_key', box.publicKey).single();

		expect(JSON.stringify(data)).not.toContain(code.replace('-', ''));
		expect(JSON.stringify(data)).not.toContain(code);
	});

	test('a wrong code claims nothing, from the box’s own network or any other', async () => {
		const box = await aBox();
		await announcedCode(box);

		await expect(verifyBoxCode(client, companyID, box.publicKey, 'AAAA-AAAA')).rejects.toBeInstanceOf(BoxRefused);
		expect(await connectedBox(companyID, box.publicKey)).toBeNull();
		await clearRefusalsOf(companyID);
	});

	test('the code is claimed from any network, typed in any case and spacing', async () => {
		const outsider = await aCompany('remote');
		const box = await aBox();
		const code = await announcedCode(box, neighbourAddress);

		await claimWithCode(outsider.companyID, box.publicKey, ` ${code.toLowerCase().replace('-', ' ')} `);

		expect((await connectedBox(outsider.companyID, box.publicKey))?.publicKey).toBe(box.publicKey);
	});

	test('five wrong codes spend the code, and the box is given another', async () => {
		const box = await aBox();
		const code = await announcedCode(box);
		for (let attempt = 0; attempt < 5; attempt += 1) {
			await expect(verifyBoxCode(client, companyID, box.publicKey, 'AAAA-AAAA')).rejects.toBeInstanceOf(BoxRefused);
		}

		await expect(verifyBoxCode(client, companyID, box.publicKey, code)).rejects.toBeInstanceOf(BoxRefused);
		expect(await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false })).toMatchObject({
			pairingCode: expect.any(String)
		});
		await clearRefusalsOf(companyID);
	});

	test('an expired code claims nothing', async () => {
		const box = await aBox();
		const code = await announcedCode(box);
		await client
			.from('empty_box')
			.update({ pairing_code_expires_at: new Date(Date.now() - 1000).toISOString() })
			.eq('public_key', box.publicKey);

		await expect(verifyBoxCode(client, companyID, box.publicKey, code)).rejects.toBeInstanceOf(BoxRefused);
		await clearRefusalsOf(companyID);
	});

	test('a company that guesses twenty times in an hour is refused even the right code', async () => {
		const guesser = await aCompany('guesser');
		const boxes = await Promise.all([aBox(), aBox(), aBox(), aBox(), aBox()]);
		for (const box of boxes) await announcedCode(box);
		for (const box of boxes) {
			for (let attempt = 0; attempt < 4; attempt += 1) {
				await expect(verifyBoxCode(client, guesser.companyID, box.publicKey, 'AAAA-AAAA')).rejects.toBeInstanceOf(BoxRefused);
			}
		}
		const target = await aBox();
		const code = await announcedCode(target);

		await expect(verifyBoxCode(client, guesser.companyID, target.publicKey, code)).rejects.toMatchObject({ status: 429 });
		await claimWithCode(companyID, target.publicKey, code);
		expect((await connectedBox(companyID, target.publicKey))?.publicKey).toBe(target.publicKey);
	});

	test('claiming binds the box to the company and takes it off the list', async () => {
		const box = await aBox();
		expect(await claimWithCode(companyID, box.publicKey, await announcedCode(box))).toBe(true);

		expect(await connectedBox(companyID, box.publicKey)).toMatchObject({
			companyID,
			publicKey: box.publicKey,
			encryptionKey: box.encryptionKey,
			holdsCompanyKey: true
		});
		expect((await companyBoxesOf(client, companyID)).sealingKey).toBe(box.encryptionKey);
		expect((await emptyBoxesAt(client, officeAddress)).map((listed) => listed.publicKey)).not.toContain(box.publicKey);
		expect(await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: true })).toEqual({ isClaimed: true });
		expect((await emptyBoxesAt(client, officeAddress)).map((listed) => listed.publicKey)).not.toContain(box.publicKey);
	});

	test('a claimed box gets its company, a host session, whether it holds the company and the model key sealed to the company', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const sealedModelKey = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };
		await keepSealedModelKey(client, companyID, sealedModelKey);

		const answered = await boxSessionFor(credentials, box.publicKey, environment, appURL);

		expect(answered?.configuration.company.id).toBe(companyID);
		expect(answered?.configuration.appURL).toBe(appURL);
		expect(answered?.holdsTheCompany).toBe(true);
		expect(answered?.sealingKey).toBe(box.encryptionKey);
		expect(answered?.sealedModelKey).toEqual(sealedModelKey);
		expect((await sessionForHost(credentials, answered?.session.accessToken ?? '')).companyID).toBe(companyID);
		expect((await connectedBox(companyID, box.publicKey))?.lastSeenAt).not.toBeNull();
	});

	test('a key given to the company is held, and removing it takes it back from the box', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const sealedModelKey = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };

		await keepSealedModelKey(client, companyID, sealedModelKey);
		expect(await companyBoxesOf(client, companyID)).toMatchObject({ hasModelKey: true });

		await forgetSealedModelKey(client, companyID);
		expect(await companyBoxesOf(client, companyID)).toMatchObject({ hasModelKey: false });
		expect((await boxSessionFor(credentials, box.publicKey, environment, appURL))?.sealedModelKey).toBeNull();
	});

	test('the holder is told to start its services again when the payer it started with is no longer what the subscription says', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		await client.from('company').update({ subscription_status: null }).eq('id', companyID);
		await keptModelKeyReport(client, companyID, { boxKey: box.publicKey }, { holdsModelKey: true });
		expect((await boxSessionFor(credentials, box.publicKey, environment, appURL))?.restartsToFollowTheModelPayer).toBe(false);

		await client.from('company').update({ subscription_status: 'active' }).eq('id', companyID);
		expect((await boxSessionFor(credentials, box.publicKey, environment, appURL))?.restartsToFollowTheModelPayer).toBe(true);

		await keptModelKeyReport(client, companyID, { boxKey: box.publicKey }, { holdsModelKey: true });
		expect((await boxSessionFor(credentials, box.publicKey, environment, appURL))?.restartsToFollowTheModelPayer).toBe(false);
		await client.from('company').update({ subscription_status: null }).eq('id', companyID);
	});

	test('a model key sealed to a key the company no longer seals to is refused', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const stranger = (await aBox()).encryptionKey;
		const sealedModelKey = { version: 1 as const, recipient: stranger, enc: stranger, ciphertext: 'c2VhbGVk' };

		await expect(keepSealedModelKey(client, companyID, sealedModelKey)).rejects.toBeInstanceOf(BoxRefused);
	});

	test('a model key sealed before HPKE still reaches its box until it is given again', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const sealedBeforeHPKE = { ephemeralPublicKey: box.encryptionKey, nonce: 'MzMzMzMzMzMzMzMz', ciphertext: 'c2VhbGVk' };
		const { error } = await client
			.from('box_keyring')
			.update({ sealed_model_key: sealedBeforeHPKE })
			.eq('company_id', companyID);
		expect(error).toBeNull();

		const answered = await boxSessionFor(credentials, box.publicKey, environment, appURL);

		expect(answered?.sealedModelKey).toEqual(sealedBeforeHPKE);
	});

	test('an unclaimed box gets no session', async () => {
		const box = await aBox();
		await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false });

		expect(await boxSessionFor(credentials, box.publicKey, environment, appURL)).toBeNull();
	});

	test('replacing with a second box moves the company to it and forgets what only the first could open', async () => {
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(companyID, first.publicKey, await announcedCode(first));
		await keepSealedModelKey(client, companyID, { version: 1, recipient: first.encryptionKey, enc: first.encryptionKey, ciphertext: 'c2VhbGVk' });

		await claimWithCode(companyID, second.publicKey, await announcedCode(second), 'replace');

		const held = await companyBoxesOf(client, companyID);
		expect(held.boxes.map((box) => box.publicKey)).toEqual([second.publicKey]);
		expect(held.sealingKey).toBe(second.encryptionKey);
		expect(held.hasModelKey).toBe(false);
		expect(await boxSessionFor(credentials, first.publicKey, environment, appURL)).toBeNull();
	});

	test('adding a second box leaves the company with the first, and the second waits for the company key from it', async () => {
		const adding = await aCompany('adding');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(adding.companyID, first.publicKey, await announcedCode(first));
		const sealedModelKey = { version: 1 as const, recipient: first.encryptionKey, enc: first.encryptionKey, ciphertext: 'c2VhbGVk' };
		await keepSealedModelKey(client, adding.companyID, sealedModelKey);

		expect(await claimWithCode(adding.companyID, second.publicKey, await announcedCode(second), 'add')).toBe(false);

		const holding = await boxSessionFor(credentials, first.publicKey, environment, appURL);
		const waiting = await boxSessionFor(credentials, second.publicKey, environment, appURL);
		expect(holding?.holdsTheCompany).toBe(true);
		expect(holding?.awaitingCompanyKey).toEqual([second.encryptionKey]);
		expect(waiting?.holdsTheCompany).toBe(false);
		expect(waiting?.sealingKey).toBe(first.encryptionKey);
		expect(waiting?.sealedCompanyKey).toBeNull();
		expect(waiting?.sealedModelKey).toBeNull();
		await expect(sessionForHost(credentials, waiting?.session.accessToken ?? '')).rejects.toMatchObject({ status: 409 });
		expect((await sessionForHost(credentials, holding?.session.accessToken ?? '')).companyID).toBe(adding.companyID);
	});

	test('a box that holds the company key hands it on, and the receiving box then gets the model key', async () => {
		const handing = await aCompany('handing');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(handing.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(handing.companyID, second.publicKey, await announcedCode(second), 'add');
		const sealedModelKey = { version: 1 as const, recipient: first.encryptionKey, enc: first.encryptionKey, ciphertext: 'c2VhbGVk' };
		await keepSealedModelKey(client, handing.companyID, sealedModelKey);
		const holder = await boxOfPublicKey(client, first.publicKey);
		const waiting = await boxOfPublicKey(client, second.publicKey);
		if (!holder || !waiting) throw new Error('both claimed boxes are found by their public keys');
		const sealedCompanyKey = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };

		await expect(keepSealedCompanyKeys(client, waiting, [sealedCompanyKey])).rejects.toBeInstanceOf(BoxRefused);
		await expect(keepSealedCompanyKeys(client, holder, [{ ...sealedCompanyKey, recipient: first.encryptionKey }])).rejects.toBeInstanceOf(BoxRefused);
		await keepSealedCompanyKeys(client, holder, [sealedCompanyKey]);

		const received = await boxSessionFor(credentials, second.publicKey, environment, appURL);
		expect(received?.sealedCompanyKey).toEqual(sealedCompanyKey);
		expect(received?.sealedModelKey).toEqual(sealedModelKey);
		expect((await boxSessionFor(credentials, first.publicKey, environment, appURL))?.awaitingCompanyKey).toEqual([]);
		expect((await connectedBox(handing.companyID, second.publicKey))?.holdsCompanyKey).toBe(true);
		await expect(keepSealedCompanyKeys(client, holder, [sealedCompanyKey])).rejects.toBeInstanceOf(BoxRefused);
	});

	test('a box on a release before v0.0.72 is told the boxes that wait by both their keys, and hands the key on naming the box', async () => {
		const earlier = await aCompany('earlier-release');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(earlier.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(earlier.companyID, second.publicKey, await announcedCode(second), 'add');
		const holder = await boxOfPublicKey(client, first.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealedCompanyKey = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };

		const serving = await boxSessionFor(credentials, first.publicKey, environment, appURL);
		expect(serving?.boxesAwaitingCompanyKey).toEqual([{ publicKey: second.publicKey, encryptionKey: second.encryptionKey }]);
		expect(serving?.awaitingCompanyKey).toEqual([second.encryptionKey]);

		const handedOn = handedOnKeysSchema.parse({ sealedKeys: [{ publicKey: second.publicKey, sealed: sealedCompanyKey }] });
		await keepSealedCompanyKeys(client, holder, handedOn.sealedKeys);

		expect((await boxSessionFor(credentials, second.publicKey, environment, appURL))?.sealedCompanyKey).toEqual(sealedCompanyKey);
		expect((await boxSessionFor(credentials, first.publicKey, environment, appURL))?.boxesAwaitingCompanyKey).toEqual([]);
		expect(handedOnKeysSchema.parse({ sealedKeys: [sealedCompanyKey] }).sealedKeys).toEqual([sealedCompanyKey]);
		expect(handedOnKeysSchema.safeParse({ sealedKeys: [{ publicKey: second.publicKey }] }).success).toBe(false);
	});

	test('a box of another company is never handed this company\'s key', async () => {
		const ours = await aCompany('key-ours');
		const theirs = await aCompany('key-theirs');
		const holderBox = await aBox();
		const strangerBox = await aBox();
		await claimWithCode(ours.companyID, holderBox.publicKey, await announcedCode(holderBox));
		await claimWithCode(theirs.companyID, strangerBox.publicKey, await announcedCode(strangerBox));
		const holder = await boxOfPublicKey(client, holderBox.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealed = { version: 1 as const, recipient: strangerBox.encryptionKey, enc: strangerBox.encryptionKey, ciphertext: 'a2V5' };

		await expect(keepSealedCompanyKeys(client, holder, [sealed])).rejects.toMatchObject({ status: 404 });
	});

	test('one box holds the company however many it adds', async () => {
		const counting = await aCompany('counting');
		const holds: boolean[] = [];
		for (let index = 0; index < 3; index += 1) {
			const box = await aBox();
			holds.push(await claimWithCode(counting.companyID, box.publicKey, await announcedCode(box), 'add'));
		}
		expect(holds).toEqual([true, false, false]);
	});

	test('an earlier host is told the role the record answers its relay', async () => {
		const earlier = await aCompany('earlier-hosts');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(earlier.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(earlier.companyID, second.publicKey, await announcedCode(second), 'add');
		for (const box of [first, second]) {
			const session = await boxSessionFor(credentials, box.publicKey, environment, appURL);
			if (!session) throw new Error('a claimed box gets a session');
			const { data, error } = await asMember(credentials, session.session.accessToken).rpc('my_app_box_role');
			if (error) throw new Error(error.message);
			expect(sessionWithWhatEarlierHostsRead(session).role).toBe(data);
		}
	});

	test('a ready follower takes the company only once the holder acknowledged a bounded lease and its heartbeat went unwritten for the lapse', async () => {
		const leased = await aCompany('leased');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(leased.companyID, first.publicKey, await announcedCode(first));
		const alone = await boxSessionFor(credentials, first.publicKey, environment, appURL);
		expect(alone?.lease).toMatchObject({ epoch: 1, isBounded: false });
		expect(await takeTheCompanyIfItsHolderStopped(credentials, first.publicKey)).toEqual({ outcome: 'not_a_follower', epoch: null, lapsesInMilliseconds: null });

		await claimWithCode(leased.companyID, second.publicKey, await announcedCode(second), 'add');
		const holder = await boxOfPublicKey(client, first.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealed = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };
		await keepSealedCompanyKeys(client, holder, [sealed]);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toEqual({ outcome: 'unbounded', epoch: 1, lapsesInMilliseconds: null });

		const bounded = await boxSessionFor(credentials, first.publicKey, environment, appURL);
		if (!bounded?.lease) throw new Error('the holder is told its lease');
		expect(bounded.lease.isBounded).toBe(true);
		await boxSessionFor(credentials, second.publicKey, environment, appURL);
		const kept = await followTheWholeLogOn(client, leased.companyID, second.publicKey);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toMatchObject({ outcome: 'unbounded' });

		await boxSessionFor(credentials, first.publicKey, environment, appURL, null, bounded.lease.transition);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toMatchObject({ outcome: 'holder_writes' });

		await theHolderWroteNothingForAMinute(client, leased.companyID);
		const silent = await boxSessionFor(credentials, first.publicKey, environment, appURL, null, bounded.lease.transition);
		expect(silent?.lease?.quietMilliseconds).toBeGreaterThanOrEqual(60_000);
		const heartbeat = `${leased.companyID}/lease/${bounded.lease.epoch}`;
		await client.storage.from('box_backup').upload(heartbeat, new Blob(['alive']), { contentType: 'application/octet-stream', upsert: true });
		const written = await boxSessionFor(credentials, first.publicKey, environment, appURL, null, bounded.lease.transition);
		expect(written?.lease?.quietMilliseconds).toBeLessThan(5_000);
		const writing = await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey);
		expect(writing.outcome).toBe('holder_writes');
		expect(writing.lapsesInMilliseconds).toBeGreaterThan(5_000);
		expect(writing.lapsesInMilliseconds).toBeLessThanOrEqual(10_000);

		await theHolderWroteNothingForAMinute(client, leased.companyID);
		await client.storage.from('box_backup').remove([heartbeat]);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toEqual({ outcome: 'taken', epoch: bounded.lease.epoch + 1, lapsesInMilliseconds: null });
		expect((await boxSessionFor(credentials, first.publicKey, environment, appURL))?.holdsTheCompany).toBe(false);
		expect(await boxSessionFor(credentials, second.publicKey, environment, appURL)).toMatchObject({
			holdsTheCompany: true,
			lease: { epoch: bounded.lease.epoch + 1, isBounded: true }
		});
		await client.storage.from('box_backup').remove(kept);
	});

	test('a ready follower takes a company no box holds once its holder is removed', async () => {
		const orphaned = await aCompany('orphaned');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(orphaned.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(orphaned.companyID, second.publicKey, await announcedCode(second), 'add');
		const holder = await boxOfPublicKey(client, first.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealed = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };
		await keepSealedCompanyKeys(client, holder, [sealed]);
		await boxSessionFor(credentials, first.publicKey, environment, appURL);
		await boxSessionFor(credentials, second.publicKey, environment, appURL);
		const kept = await followTheWholeLogOn(client, orphaned.companyID, second.publicKey);

		expect(await releaseBox(client, orphaned.companyID, first.publicKey)).toBe(true);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toMatchObject({ outcome: 'holder_writes' });

		await theHolderWroteNothingForAMinute(client, orphaned.companyID);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toMatchObject({ outcome: 'taken' });
		expect((await boxSessionFor(credentials, second.publicKey, environment, appURL))?.holdsTheCompany).toBe(true);
		await client.storage.from('box_backup').remove(kept);
	});

	test('a follower takes the company at once from a holder that released it, and the holder keeps it when no follower does', async () => {
		const stopping = await aCompany('stopping');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(stopping.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(stopping.companyID, second.publicKey, await announcedCode(second), 'add');
		const holder = await boxOfPublicKey(client, first.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealed = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };
		await keepSealedCompanyKeys(client, holder, [sealed]);
		const held = await boxSessionFor(credentials, first.publicKey, environment, appURL);
		if (!held?.lease) throw new Error('the holder is told its lease');
		await boxSessionFor(credentials, second.publicKey, environment, appURL);
		const kept = await followTheWholeLogOn(client, stopping.companyID, second.publicKey);
		const { POST: releasedRoute } = await import('../../src/routes/api/box/lease/released/+server');
		const releasing = async (box: Box, epoch: number) => {
			const request = new Request('https://intern.example.test/api/box/lease/released', {
				method: 'POST',
				headers: { authorization: `Bearer ${await box.sign()}`, 'content-type': 'application/json' },
				body: JSON.stringify({ epoch })
			});
			const response = await releasedRoute({ request, platform: { env: environment }, url: new URL(request.url) } as never);
			expect(response.status).toBe(200);
			return z.object({ isReleased: z.boolean() }).parse(await response.json()).isReleased;
		};

		expect(await releasing(second, held.lease.epoch)).toBe(false);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toMatchObject({ outcome: 'unbounded' });
		expect(await releasing(first, held.lease.epoch)).toBe(true);
		expect((await boxSessionFor(credentials, first.publicKey, environment, appURL))?.holdsTheCompany).toBe(true);
		expect(await takeTheCompanyIfItsHolderStopped(credentials, second.publicKey)).toEqual({ outcome: 'taken', epoch: held.lease.epoch + 1, lapsesInMilliseconds: null });
		expect((await boxSessionFor(credentials, first.publicKey, environment, appURL))?.holdsTheCompany).toBe(false);
		await client.storage.from('box_backup').remove(kept);
	});

	test('the other boxes are aimed at the release the holder is about to take, and the holder waits for them', async () => {
		const updating = await aCompany('updating');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(updating.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(updating.companyID, second.publicKey, await announcedCode(second), 'add');
		await boxSessionFor(credentials, first.publicKey, environment, appURL, 'v0.0.1');
		expect((await boxSessionFor(credentials, second.publicKey, environment, appURL, 'v0.0.1'))?.targetVersion).toBeNull();

		await expect(aimTheOtherBoxesAt(client, second.publicKey, 'v0.0.2')).rejects.toMatchObject({ status: 409 });
		expect((await aimTheOtherBoxesAt(client, first.publicKey, 'v0.0.2')).map((short) => short.publicKey)).toEqual([second.publicKey]);
		expect((await boxSessionFor(credentials, second.publicKey, environment, appURL, 'v0.0.1'))?.targetVersion).toBe('v0.0.2');
		expect((await boxSessionFor(credentials, first.publicKey, environment, appURL, 'v0.0.1'))?.targetVersion).toBeNull();

		await boxSessionFor(credentials, second.publicKey, environment, appURL, 'v0.0.2');
		expect(await aimTheOtherBoxesAt(client, first.publicKey, 'v0.0.2')).toEqual([]);
	});

	test('a follower that runs a newer release than the company target is never aimed back at the older one', async () => {
		const outrun = await aCompany('outrun-target');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(outrun.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(outrun.companyID, second.publicKey, await announcedCode(second), 'add');
		await boxSessionFor(credentials, first.publicKey, environment, appURL, 'v0.0.28');
		await boxSessionFor(credentials, second.publicKey, environment, appURL, 'v0.0.76');

		expect(await aimTheOtherBoxesAt(client, first.publicKey, 'v0.0.28')).toEqual([]);
		expect((await boxSessionFor(credentials, second.publicKey, environment, appURL, 'v0.0.76'))?.targetVersion).toBeNull();
		expect((await boxSessionFor(credentials, second.publicKey, environment, appURL, 'v0.0.1'))?.targetVersion).toBe('v0.0.28');
	});

	test('the newest snapshot the boxes share is the newest readable one sealed to the company key', async () => {
		const backingUp = await aCompany('backing-up');
		const first = await aBox();
		await claimWithCode(backingUp.companyID, first.publicKey, await announcedCode(first));
		const bucket = client.storage.from('box_backup');
		const snapshots = `${backingUp.companyID}/snapshots`;
		const manifestOf = (name: string, sealingKey: string, createdAt: string) =>
			new Blob([JSON.stringify({ version: 2, name, sealingKey, createdAt, archive: {}, chunks: {} })], { type: 'application/json' });
		expect(await newestKeptBackupAt(client, backingUp.companyID, first.encryptionKey)).toBeNull();

		await bucket.upload(`${snapshots}/internkim-snapshot-20261017T030000Z.json`, manifestOf('internkim-snapshot-20261017T030000Z.json', first.encryptionKey, '2026-10-17T03:00:00Z'));
		await bucket.upload(`${snapshots}/internkim-snapshot-20261018T030000Z.json`, manifestOf('internkim-snapshot-20261018T030000Z.json', 'o'.repeat(43), '2026-10-18T03:00:00Z'));
		await bucket.upload(`${snapshots}/internkim-snapshot-20261019T030000Z.json`, new Blob(['half written']));

		expect(await newestKeptBackupAt(client, backingUp.companyID, first.encryptionKey)).toBe('2026-10-17T03:00:00Z');
		await bucket.remove([
			`${snapshots}/internkim-snapshot-20261017T030000Z.json`,
			`${snapshots}/internkim-snapshot-20261018T030000Z.json`,
			`${snapshots}/internkim-snapshot-20261019T030000Z.json`
		]);
	});

	test('the base backup the log starts from is a backup the boxes share before any snapshot', async () => {
		const logging = await aCompany('logging');
		const first = await aBox();
		await claimWithCode(logging.companyID, first.publicKey, await announcedCode(first));
		const bucket = client.storage.from('box_backup');
		const snapshot = `${logging.companyID}/snapshots/internkim-snapshot-20261021T030000Z.json`;
		const baseBackup = `${logging.companyID}/base/internkim-base-20261022T030000Z.json`;
		const documentOf = (version: number, name: string, createdAt: string) =>
			new Blob([JSON.stringify({ version, name, sealingKey: first.encryptionKey, createdAt })], { type: 'application/json' });

		await bucket.upload(baseBackup, documentOf(1, 'internkim-base-20261022T030000Z.json', '2026-10-22T03:00:00Z'));
		expect(await newestKeptBackupAt(client, logging.companyID, first.encryptionKey)).toBe('2026-10-22T03:00:00Z');

		await bucket.upload(snapshot, documentOf(2, 'internkim-snapshot-20261021T030000Z.json', '2026-10-21T03:00:00Z'));
		expect(await newestKeptBackupAt(client, logging.companyID, first.encryptionKey)).toBe('2026-10-22T03:00:00Z');
		await bucket.remove([snapshot, baseBackup]);
	});


	test('an administrator disconnects one box, which then announces as empty, and the others stay', async () => {
		const releasing = await aCompany('releasing');
		const box = await aBox();
		const staying = await aBox();
		await claimWithCode(releasing.companyID, box.publicKey, await announcedCode(box));
		await claimWithCode(releasing.companyID, staying.publicKey, await announcedCode(staying), 'add');

		expect(await releaseBox(client, releasing.companyID, box.publicKey)).toBe(true);

		expect(await connectedBox(releasing.companyID, box.publicKey)).toBeNull();
		expect(await connectedBox(releasing.companyID, staying.publicKey)).not.toBeNull();
		expect(await boxSessionFor(credentials, box.publicKey, environment, appURL)).toBeNull();
		const announced = await announceBox(client, {
			publicKey: box.publicKey,
			encryptionKey: box.encryptionKey,
			publicAddress: officeAddress,
			wantsPairingCode: true
		});
		expect(announced).toMatchObject({ isClaimed: false, pairingCode: expect.any(String) });
		expect(await releaseBox(client, releasing.companyID, box.publicKey)).toBe(false);
	});

	test('an administrator cannot disconnect another company\'s box', async () => {
		const ours = await aCompany('release-ours');
		const theirs = await aCompany('release-theirs');
		const box = await aBox();
		await claimWithCode(theirs.companyID, box.publicKey, await announcedCode(box));

		expect(await releaseBox(client, ours.companyID, box.publicKey)).toBe(false);
		expect(await connectedBox(theirs.companyID, box.publicKey)).not.toBeNull();
	});

	test('a box reset by whoever holds it releases itself from the company that claimed it', async () => {
		const claiming = await aCompany('claiming-by-mistake');
		const box = await aBox();
		await claimWithCode(claiming.companyID, box.publicKey, await announcedCode(box));

		expect(await releaseBoxOfKey(client, box.publicKey)).toBe(true);

		expect(await connectedBox(claiming.companyID, box.publicKey)).toBeNull();
		expect(await boxSessionFor(credentials, box.publicKey, environment, appURL)).toBeNull();
		const announced = await announceBox(client, {
			publicKey: box.publicKey,
			encryptionKey: box.encryptionKey,
			publicAddress: officeAddress,
			wantsPairingCode: true
		});
		expect(announced).toMatchObject({ isClaimed: false, pairingCode: expect.any(String) });
		expect(await releaseBoxOfKey(client, box.publicKey)).toBe(false);
	});

	test('a model key waits for a connected box', async () => {
		const empty = await aCompany('empty');
		const boxKey = 'e06Qm75__kTEZaIgA31gjuNYl9Me-XLwf3SJLLD3PxM';
		const sealedModelKey = { version: 1 as const, recipient: boxKey, enc: boxKey, ciphertext: 'c2VhbGVk' };

		await expect(keepSealedModelKey(client, empty.companyID, sealedModelKey)).rejects.toBeInstanceOf(BoxRefused);
	});
});

describe('changing the Wi-Fi network of a connected box', () => {
	test('an administrator requests a change, the box fetches it, and reports back', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const requestID = crypto.randomUUID();
		const sealed = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };

		expect(await requestWifiChange(client, companyID, box.publicKey, requestID, sealed)).toEqual({ pendingRequestID: requestID, outcome: null, nearbyNetworks: [], scannedAt: null });

		const fetched = await boxOfPublicKey(client, box.publicKey);
		if (!fetched) throw new Error('a claimed box is found by its public key');
		expect(pendingWifiChangeOf(fetched)).toEqual({ requestID, sealed });

		await reportWifiOutcome(client, fetched, requestID, 'joined');

		expect(await wifiChangeStatusFor(client, companyID, box.publicKey)).toMatchObject({
			pendingRequestID: null,
			outcome: { requestID, result: 'joined' }
		});
		const cleared = await boxOfPublicKey(client, box.publicKey);
		if (!cleared) throw new Error('a claimed box is found by its public key');
		expect(pendingWifiChangeOf(cleared)).toBeNull();
	});

	test('an outcome naming a request that is not pending is refused, and clears nothing', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const requestID = crypto.randomUUID();
		const sealed = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };
		await requestWifiChange(client, companyID, box.publicKey, requestID, sealed);
		const current = await boxOfPublicKey(client, box.publicKey);
		if (!current) throw new Error('a claimed box is found by its public key');

		await expect(reportWifiOutcome(client, current, crypto.randomUUID(), 'failed')).rejects.toBeInstanceOf(BoxRefused);

		expect(await wifiChangeStatusFor(client, companyID, box.publicKey)).toMatchObject({ pendingRequestID: requestID, outcome: null });
	});

	test('the nearby networks a box reports are read back by an administrator', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const fetched = await boxOfPublicKey(client, box.publicKey);
		if (!fetched) throw new Error('a claimed box is found by its public key');
		const networks = [{ ssid: 'Sample Office', signalPercent: 80, isSecured: true }];

		await recordNearbyNetworks(client, fetched, networks);

		expect(await wifiChangeStatusFor(client, companyID, box.publicKey)).toMatchObject({ nearbyNetworks: networks });
	});

	test('a fetch without nearby networks keeps the previous list', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const fetched = await boxOfPublicKey(client, box.publicKey);
		if (!fetched) throw new Error('a claimed box is found by its public key');
		const networks = [{ ssid: 'Sample Office', signalPercent: 80, isSecured: false }];
		await recordNearbyNetworks(client, fetched, networks);

		const again = await boxOfPublicKey(client, box.publicKey);
		if (!again) throw new Error('a claimed box is found by its public key');
		expect(pendingWifiChangeOf(again)).toBeNull();

		expect(await wifiChangeStatusFor(client, companyID, box.publicKey)).toMatchObject({ nearbyNetworks: networks });
	});

	test('a Wi-Fi change waits for a connected box', async () => {
		const empty = await aCompany('wifi-empty');
		const boxKey = 'e06Qm75__kTEZaIgA31gjuNYl9Me-XLwf3SJLLD3PxM';
		const sealed = { version: 1 as const, recipient: boxKey, enc: boxKey, ciphertext: 'c2VhbGVk' };

		await expect(requestWifiChange(client, empty.companyID, boxKey, crypto.randomUUID(), sealed)).rejects.toBeInstanceOf(BoxRefused);
	});

	test('a box that belongs to no company has no Wi-Fi change to fetch', async () => {
		const box = await aBox();
		await announceBox(client, { publicKey: box.publicKey, encryptionKey: box.encryptionKey, publicAddress: officeAddress, wantsPairingCode: false });

		expect(await boxOfPublicKey(client, box.publicKey)).toBeNull();
	});
});

describe('setting the admin password of a connected box', () => {
	async function aClaimedBoxWithAnAdminAccount() {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const claimed = await boxOfPublicKey(client, box.publicKey);
		if (!claimed) throw new Error('a claimed box is found by its public key');
		await noteAdminAccount(client, claimed);
		return box;
	}

	test('an administrator sets a password, the box fetches it, and reports it applied', async () => {
		const box = await aClaimedBoxWithAnAdminAccount();
		const settingID = crypto.randomUUID();
		const sealed = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };

		expect(await requestAdminPassword(client, companyID, box.publicKey, settingID, sealed)).toEqual({ hasAdminAccount: true, pendingSettingID: settingID, outcome: null });
		expect((await connectedBox(companyID, box.publicKey))?.hasAdminAccount).toBe(true);

		const fetched = await boxOfPublicKey(client, box.publicKey);
		if (!fetched) throw new Error('a claimed box is found by its public key');
		expect(pendingAdminPasswordOf(fetched)).toEqual({ settingID, sealed });

		await reportAdminPasswordOutcome(client, fetched, settingID, 'applied');

		expect(await adminPasswordStatusFor(client, companyID, box.publicKey)).toMatchObject({
			hasAdminAccount: true,
			pendingSettingID: null,
			outcome: { settingID, result: 'applied' }
		});
		const cleared = await boxOfPublicKey(client, box.publicKey);
		if (!cleared) throw new Error('a claimed box is found by its public key');
		expect(pendingAdminPasswordOf(cleared)).toBeNull();
	});

	test('an outcome naming a setting that is not pending is refused, and clears nothing', async () => {
		const box = await aClaimedBoxWithAnAdminAccount();
		const settingID = crypto.randomUUID();
		const sealed = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };
		await requestAdminPassword(client, companyID, box.publicKey, settingID, sealed);
		const current = await boxOfPublicKey(client, box.publicKey);
		if (!current) throw new Error('a claimed box is found by its public key');

		await expect(reportAdminPasswordOutcome(client, current, crypto.randomUUID(), 'failed')).rejects.toBeInstanceOf(BoxRefused);

		expect(await adminPasswordStatusFor(client, companyID, box.publicKey)).toMatchObject({ pendingSettingID: settingID, outcome: null });
	});

	test('a box that never asked for an admin password has no admin account to set one for', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const sealed = { version: 1 as const, recipient: box.encryptionKey, enc: box.encryptionKey, ciphertext: 'c2VhbGVk' };

		expect((await connectedBox(companyID, box.publicKey))?.hasAdminAccount).toBe(false);
		await expect(requestAdminPassword(client, companyID, box.publicKey, crypto.randomUUID(), sealed)).rejects.toBeInstanceOf(BoxRefused);
	});
});

describe('a connection file claims the computer it is installed on', () => {
	test('the file names the company once, and the computer then gets its session', async () => {
		const served = await aCompany('file-claims');
		const box = await aBox();
		const issued = await issueAgentKey(client, served.companyID, companyComputerName, { replaceStanding: true });

		expect(await claimBoxWithConnectionFile(client, box.publicKey, box.encryptionKey, issued.apiKey)).toBe(served.companyID);
		const answered = await boxSessionFor(credentials, box.publicKey, environment, appURL);

		expect(answered?.configuration.company.id).toBe(served.companyID);
	});

	test('a file already used claims nothing more', async () => {
		const served = await aCompany('file-spent');
		const first = await aBox();
		const second = await aBox();
		const issued = await issueAgentKey(client, served.companyID, companyComputerName, { replaceStanding: true });
		await claimBoxWithConnectionFile(client, first.publicKey, first.encryptionKey, issued.apiKey);

		expect(await claimBoxWithConnectionFile(client, second.publicKey, second.encryptionKey, issued.apiKey)).toBeNull();
		expect(await boxSessionFor(credentials, second.publicKey, environment, appURL)).toBeNull();
	});

	test('only a connection file key claims, not another key the company holds', async () => {
		const box = await aBox();
		const other = await issueAgentKey(client, companyID, `another-caller-${stamp}`);

		expect(await claimBoxWithConnectionFile(client, box.publicKey, box.encryptionKey, other.apiKey)).toBeNull();
	});

	test('a file of a company a box holds claims the computer as a follower, as its code would', async () => {
		const served = await aCompany('box-serves');
		const serving = await aBox();
		await claimWithCode(served.companyID, serving.publicKey, await announcedCode(serving));
		const issued = await issueAgentKey(client, served.companyID, companyComputerName);
		const computer = await aBox();

		expect(await claimBoxWithConnectionFile(client, computer.publicKey, computer.encryptionKey, issued.apiKey)).toBe(served.companyID);

		expect((await companyBoxesOf(client, served.companyID)).boxes.map((box) => box.publicKey).sort()).toEqual([serving.publicKey, computer.publicKey].sort());
		expect(await holderOf(served.companyID)).toBe(serving.publicKey);
		expect((await boxSessionFor(credentials, computer.publicKey, environment, appURL))?.holdsTheCompany).toBe(false);
	});
});

describe('a follower is ready once it followed the log', () => {
	test('through the followed route, once it reports the newest piece the store keeps', async () => {
		const following = await aCompany('following');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(following.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(following.companyID, second.publicKey, await announcedCode(second), 'add');
		const holder = await boxOfPublicKey(client, first.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealed = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };
		await keepSealedCompanyKeys(client, holder, [sealed]);
		await boxSessionFor(credentials, first.publicKey, environment, appURL);
		await boxSessionFor(credentials, second.publicKey, environment, appURL);
		const baseBackup = `${following.companyID}/base/internkim-base-20261214T000000Z.json`;
		await client.storage.from('box_backup').upload(baseBackup, new Blob(['sealed']), { contentType: 'application/json' });
		const walFolder = `${following.companyID}/wal/7000`;
		const piece = `${walFolder}/00000001-0000000001000000-0000000001000100`;
		await client.storage.from('box_backup').upload(piece, new Blob(['sealed']), { contentType: 'application/octet-stream' });
		const keptAt = (await client.storage.from('box_backup').list(walFolder)).data?.[0]?.created_at ?? '';
		const { POST: followedRoute } = await import('../../src/routes/api/box/followed/+server');
		const reportOf = async (box: Box, body: unknown) =>
			followedRoute({
				request: new Request('https://intern.example.test/api/box/followed', {
					method: 'POST',
					headers: { authorization: `Bearer ${await box.sign()}`, 'content-type': 'application/json' },
					body: JSON.stringify(body)
				}),
				platform: { env: environment }
			} as never);

		expect(await connectedBox(following.companyID, second.publicKey)).toMatchObject({ isReady: false, share: null });
		await expect(reportOf(second, { followedThrough: 'yesterday' })).rejects.toMatchObject({ status: 400 });
		expect((await reportOf(second, { followedThrough: keptAt })).status).toBe(204);
		expect(await connectedBox(following.companyID, second.publicKey)).toMatchObject({ isReady: true, share: null });

		await client.storage.from('box_backup').remove([piece, baseBackup]);
	});
});

describe('a follower on an earlier release keeps its share of the log', () => {
	test('a follower is ready once it reports holding its whole share through the newest piece the store keeps', async () => {
		const sharing = await aCompany('sharing');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(sharing.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(sharing.companyID, second.publicKey, await announcedCode(second), 'add');
		const holder = await boxOfPublicKey(client, first.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const sealed = { version: 1 as const, recipient: second.encryptionKey, enc: second.encryptionKey, ciphertext: 'a2V5' };
		await keepSealedCompanyKeys(client, holder, [sealed]);
		await boxSessionFor(credentials, first.publicKey, environment, appURL);
		await boxSessionFor(credentials, second.publicKey, environment, appURL);
		const baseBackup = `${sharing.companyID}/base/internkim-base-20261124T000000Z.json`;
		await client.storage.from('box_backup').upload(baseBackup, new Blob(['sealed']), { contentType: 'application/json' });
		const walFolder = `${sharing.companyID}/wal/7000`;
		const piece = `${walFolder}/00000001-0000000001000000-0000000001000100`;
		await client.storage.from('box_backup').upload(piece, new Blob(['sealed']), { contentType: 'application/octet-stream' });
		const listed = await client.storage.from('box_backup').list(walFolder);
		const keptAt = listed.data?.[0]?.created_at ?? null;
		const follower = await boxOfPublicKey(client, second.publicKey);
		if (!follower || !keptAt) throw new Error('the follower and the piece it holds are in the record');

		const placement = await reportBoxShare(client, follower, null);
		expect(placement.followers).toEqual([{ publicKey: second.publicKey, keptThrough: null }]);
		expect(await connectedBox(sharing.companyID, second.publicKey)).toMatchObject({ isReady: false, share: null });
		expect(await connectedBox(sharing.companyID, first.publicKey)).toMatchObject({ isReady: true, share: null });

		const report = { rankedAgainst: placement.followersDigest, keptThrough: keptAt, sharePieces: 1, heldPieces: 1, logPieces: 1 };
		const reported = await reportBoxShare(client, follower, report);
		expect(Date.parse(reported.followers[0]?.keptThrough ?? '')).toBe(Date.parse(keptAt));
		expect(await connectedBox(sharing.companyID, second.publicKey)).toMatchObject({ isReady: true, share: 1 });

		await expect(reportBoxShare(client, follower, { ...report, sharePieces: 2 })).rejects.toMatchObject({ status: 400 });
		await client.storage.from('box_backup').remove([piece, baseBackup]);
	});
});

describe('the routes a company computer calls accept its session', () => {
	test('a host session names the company it was issued for', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const answered = await boxSessionFor(credentials, box.publicKey, environment, appURL);

		const agent = await callingAgent(requestBearing(answered?.session.accessToken ?? ''), environment);

		expect(agent.companyID).toBe(companyID);
	});

	test('a token naming the company for anyone but its host account is not a company computer', async () => {
		const token = await recordTokenFor(signingKey, projectURL, {
			userID: crypto.randomUUID(),
			email: `box-ours-${stamp}-admin@example.test`,
			appMetadata: { company_id: companyID }
		});

		await expect(sessionForHost(credentials, token.accessToken)).rejects.toMatchObject({ status: 403 });
	});

	test('a member’s own session is not a company computer', async () => {
		const memberSession = await sessionForMember(credentials, adminMemberID);

		await expect(callingAgent(requestBearing(memberSession.accessToken), environment)).rejects.toMatchObject({ status: 403 });
	});

	test('asking for a host session with one hands the same one back, unrenewed', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const answered = await boxSessionFor(credentials, box.publicKey, environment, appURL);
		const presented = answered?.session;
		if (!presented) throw new Error('a claimed box gets a session');

		expect(await sessionForHost(credentials, presented.accessToken)).toEqual(presented);
	});

	test('a computer the company replaced can neither call its routes nor touch its record, though its session has not expired', async () => {
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(companyID, first.publicKey, await announcedCode(first));
		const forgotten = (await boxSessionFor(credentials, first.publicKey, environment, appURL))?.session.accessToken ?? '';
		await claimWithCode(companyID, second.publicKey, await announcedCode(second));
		const current = (await boxSessionFor(credentials, second.publicKey, environment, appURL))?.session.accessToken ?? '';

		await expect(callingAgent(requestBearing(forgotten), environment)).rejects.toMatchObject({ status: 403 });
		await expect(sessionForHost(credentials, forgotten)).rejects.toThrow('no company computer');
		const planted = await asMember({ projectURL, publishableKey }, forgotten)
			.from('contact')
			.insert({ company_id: companyID, name: `Planted by a forgotten computer ${stamp}` });
		expect(planted.error?.code).toBe('42501');

		expect((await callingAgent(requestBearing(current), environment)).companyID).toBe(companyID);
		const kept = await asMember({ projectURL, publishableKey }, current)
			.from('contact')
			.insert({ company_id: companyID, name: `Kept by the connected computer ${stamp}` });
		expect(kept.error).toBeNull();
	});

	test('a session issued since the record began asking which computer holds it must name one', async () => {
		const box = await aBox();
		await claimWithCode(companyID, box.publicKey, await announcedCode(box));
		const named = (await boxSessionFor(credentials, box.publicKey, environment, appURL))?.session.accessToken ?? '';
		const unnamed = await recordTokenFor(signingKey, projectURL, {
			userID: decodeJwt(named).sub ?? '',
			email: hostAddressOf(companyID),
			appMetadata: { company_id: companyID }
		});

		expect((await sessionForHost(credentials, named)).companyID).toBe(companyID);
		await expect(sessionForHost(credentials, unnamed.accessToken)).rejects.toMatchObject({ status: 403 });
		await expect(callingAgent(requestBearing(unnamed.accessToken), environment)).rejects.toMatchObject({ status: 403 });
		const planted = await asMember({ projectURL, publishableKey }, unnamed.accessToken)
			.from('contact')
			.insert({ company_id: companyID, name: `Planted by a session naming no computer ${stamp}` });
		expect(planted.error?.code).toBe('42501');
	});

	test('a computer the administrator disconnected is refused at once', async () => {
		const disconnecting = await aCompany('disconnecting');
		const box = await aBox();
		await claimWithCode(disconnecting.companyID, box.publicKey, await announcedCode(box));
		const held = (await boxSessionFor(credentials, box.publicKey, environment, appURL))?.session.accessToken ?? '';
		expect((await sessionForHost(credentials, held)).companyID).toBe(disconnecting.companyID);

		await releaseBox(client, disconnecting.companyID, box.publicKey);

		await expect(sessionForHost(credentials, held)).rejects.toMatchObject({ status: 403 });
	});

	test('an agent key buys no host session and calls no route', async () => {
		const standing = await issueAgentKey(client, companyID, `standing-key-${stamp}`);

		await expect(sessionForHost(credentials, standing.apiKey)).rejects.toThrow('no company computer');
		await expect(callingAgent(requestBearing(standing.apiKey), environment)).rejects.toMatchObject({ status: 403 });
	});

	test('a member’s own session buys no host session', async () => {
		const memberSession = await sessionForMember(credentials, adminMemberID);

		await expect(sessionForHost(credentials, memberSession.accessToken)).rejects.toThrow('no company computer');
	});
});

describe('the routes a box calls', () => {
	type BoxRoute = (event: never) => Response | Promise<Response>;

	async function askedOf(route: BoxRoute, box: Box, path: string, body: unknown): Promise<Record<string, unknown>> {
		const request = new Request(`https://intern.example.test/api/box/${path}`, {
			method: 'POST',
			headers: { authorization: `Bearer ${await box.sign()}`, 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		const response = await route({ request, platform: { env: environment }, url: new URL(request.url) } as never);
		expect(response.status).toBe(200);
		return z.record(z.string(), z.unknown()).parse(await response.json());
	}

	test('answer what hosts released before holdsTheCompany read, beside what later hosts read', async () => {
		const wired = await aCompany('wired');
		const first = await aBox();
		const second = await aBox();
		await claimWithCode(wired.companyID, first.publicKey, await announcedCode(first));
		await claimWithCode(wired.companyID, second.publicKey, await announcedCode(second), 'add');
		const [{ POST: sessionRoute }, { POST: shareRoute }, { POST: releaseRoute }] = await Promise.all([
			import('../../src/routes/api/box/session/+server'),
			import('../../src/routes/api/box/share/+server'),
			import('../../src/routes/api/box/release/+server')
		]);

		expect(await askedOf(sessionRoute, second, 'session', {})).toMatchObject({ holdsTheCompany: false, role: 'standby' });
		expect(await askedOf(sessionRoute, first, 'session', {})).toMatchObject({ holdsTheCompany: true, role: 'service' });
		const placement = await askedOf(shareRoute, second, 'share', { report: null });
		expect(placement.standbysDigest).toBe(placement.followersDigest);
		expect(placement.standbys).toEqual(placement.followers);
		const shortOfIt = await askedOf(releaseRoute, first, 'release', { targetVersion: 'v0.0.2' });
		expect(shortOfIt.otherBoxesShortOfIt).toEqual([{ publicKey: second.publicKey, hostName: null, packageVersion: null }]);
		expect(shortOfIt.standbyBoxesShortOfIt).toEqual(shortOfIt.otherBoxesShortOfIt);
	});
});

test('the session route says in its body that a box has no company, which a 404 alone does not', async () => {
	const box = await aBox();
	const { POST: sessionRoute } = await import('../../src/routes/api/box/session/+server');
	const request = new Request('https://intern.example.test/api/box/session', {
		method: 'POST',
		headers: { authorization: `Bearer ${await box.sign()}`, 'content-type': 'application/json' },
		body: '{}'
	});
	const response = await sessionRoute({ request, platform: { env: environment }, url: new URL(request.url) } as never);

	expect(response.status).toBe(404);
	const answered: unknown = await response.json();
	expect(answered).toMatchObject({ hasNoCompany: true });
});

describe('the seeded company', () => {
	const seededCompanyID = '000000cc-0000-4000-8000-000000000001';

	test('a connection file claims a computer for it through the claim route', async () => {
		const { POST: claimRoute } = await import('../../src/routes/api/box/claim/+server');
		const { data: standing } = await client.from('agent').select('*').eq('company_id', seededCompanyID).eq('name', companyComputerName).maybeSingle();
		const box = await aBox();
		const issued = await issueAgentKey(client, seededCompanyID, companyComputerName, { replaceStanding: true });
		try {
			const request = new Request('https://intern.example.test/api/box/claim', {
				method: 'POST',
				headers: { authorization: `Bearer ${await box.sign()}`, 'content-type': 'application/json' },
				body: JSON.stringify({ encryptionKey: box.encryptionKey, connectionKey: issued.apiKey })
			});
			const response = await claimRoute({ request, platform: { env: environment }, url: new URL(request.url) } as never);

			expect(response.status).toBe(200);
			const answered: unknown = await response.json();
			expect(answered).toEqual({ companyID: seededCompanyID });
		} finally {
			await client.from('box').delete().eq('public_key', box.publicKey);
			if (standing) await client.from('agent').upsert(standing);
			if (!standing) await client.from('agent').delete().eq('id', issued.agentID);
		}
	});
});

describe('an administrator\'s passkey keeps the company key', () => {
	test('a box that holds the company key seals it to the passkey an administrator asked for, and only that administrator reads the seal', async () => {
		const { companyID: sealingCompanyID, member } = await anAdministratorOf('passkey-seal');
		const { member: stranger } = await anAdministratorOf('passkey-stranger');
		const holderBox = await aBox();
		await claimWithCode(sealingCompanyID, holderBox.publicKey, await announcedCode(holderBox));
		const holder = await boxOfPublicKey(client, holderBox.publicKey);
		if (!holder) throw new Error('a claimed box is found by its public key');
		const recipient = aPasskeyRecipient();

		const asked = await askForCompanyKeySeal(member, { recipient, credentialID: 'passkey-credential-sample' });
		expect(asked.map((seal) => [seal.recipient, seal.sealed])).toEqual([[recipient, null]]);
		expect(await askForCompanyKeySeal(member, { recipient, credentialID: 'passkey-credential-sample' })).toHaveLength(1);
		const waitingForThePasskey = await boxSessionFor(credentials, holderBox.publicKey, environment, appURL);
		expect(waitingForThePasskey?.awaitingCompanyKey).toEqual([recipient]);
		expect(waitingForThePasskey?.boxesAwaitingCompanyKey).toEqual([]);

		await expect(keepSealedCompanyKeys(client, holder, [sealedTo(aPasskeyRecipient())])).rejects.toMatchObject({ status: 404 });
		await keepSealedCompanyKeys(client, holder, [sealedTo(recipient)]);

		const [kept] = await companyKeySealsOf(member);
		expect(kept?.sealed).toEqual(sealedTo(recipient));
		expect(kept?.sealedAt).not.toBeNull();
		expect((await boxSessionFor(credentials, holderBox.publicKey, environment, appURL))?.awaitingCompanyKey).toEqual([]);
		expect(await companyKeySealsOf(stranger)).toEqual([]);
	});

	test('a fresh box replacing every box of a company a passkey keeps the key of waits for an administrator, who hands it the key', async () => {
		const { companyID: recoveringCompanyID, member } = await anAdministratorOf('passkey-recovery');
		const lostBox = await aBox();
		const freshBox = await aBox();
		await claimWithCode(recoveringCompanyID, lostBox.publicKey, await announcedCode(lostBox));
		const lost = await boxOfPublicKey(client, lostBox.publicKey);
		if (!lost) throw new Error('a claimed box is found by its public key');
		const recipient = aPasskeyRecipient();
		await askForCompanyKeySeal(member, { recipient, credentialID: 'passkey-credential-sample' });
		await keepSealedCompanyKeys(client, lost, [sealedTo(recipient)]);

		expect(await claimWithCode(recoveringCompanyID, freshBox.publicKey, await announcedCode(freshBox), 'replace')).toBe(true);

		const waiting = await boxSessionFor(credentials, freshBox.publicKey, environment, appURL);
		expect(waiting?.sealingKey).toBe(lostBox.encryptionKey);
		expect(waiting?.sealedCompanyKey).toBeNull();
		expect(waiting?.awaitsAnAdministrator).toBe(true);

		await expect(handCompanyKeyToBox(client, recoveringCompanyID, freshBox.publicKey, sealedTo(aPasskeyRecipient()))).rejects.toMatchObject({ status: 400 });
		await expect(handCompanyKeyToBox(client, recoveringCompanyID, lostBox.publicKey, sealedTo(lostBox.encryptionKey))).rejects.toMatchObject({ status: 404 });
		await handCompanyKeyToBox(client, recoveringCompanyID, freshBox.publicKey, sealedTo(freshBox.encryptionKey));

		const received = await boxSessionFor(credentials, freshBox.publicKey, environment, appURL);
		expect(received?.sealedCompanyKey).toEqual(sealedTo(freshBox.encryptionKey));
		expect(received?.awaitsAnAdministrator).toBe(false);
		expect((await connectedBox(recoveringCompanyID, freshBox.publicKey))?.holdsCompanyKey).toBe(true);
		await expect(handCompanyKeyToBox(client, recoveringCompanyID, freshBox.publicKey, sealedTo(freshBox.encryptionKey))).rejects.toBeInstanceOf(BoxRefused);
	});
});
