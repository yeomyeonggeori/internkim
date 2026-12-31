import { afterAll, beforeAll, describe, expect, mock, spyOn, test } from 'bun:test';
import { x25519 } from '@noble/curves/ed25519.js';
import { z } from 'zod';
import { sealedSecretSchema, type SealedSecret } from '../../src/lib/company/box';
import { base64URLOf } from '../../src/lib/company/seal-to-box';
import { addMember, asMember, controlPlane, issuePersonalAccessToken, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { fullPublicAPIPermission, type PublicAPIPermission } from '../../src/lib/public-api-permission';
import { imapConnectionOf, mailPasswordPurpose } from '../../src/lib/server/mail-account';
import { keepMemberCredential } from '../../src/lib/server/member-credential';
import { mailAccountCredentialKind } from '../../src/lib/server/public-api/catalog/credential';
import { resealMailAccounts } from '../../scripts/reseal-mail-accounts';
import { openedBy } from '../unit/company/open-from-box';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';
import { heldToTheContract } from './tool-answers';

const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

mock.module('$env/dynamic/private', () => ({ env: environment }));

const { GET: readOwnAccount, PUT: writeOwnAccount } = await import('../../src/routes/api/member/mail-account/+server');
const { GET: readAccountAsHost } = await import('../../src/routes/api/agent/mail-account/+server');
const { GET: readAccountsAsHost } = await import('../../src/routes/api/agent/mail-accounts/+server');
const { toolCalledByMember } = await import('../../src/lib/server/public-api/tool-call');

const networkHookTimeout = 60_000;
const credentials = { projectURL, serviceRoleKey, signingKey };
const client = controlPlane(credentials);
const stamp = Date.now();
const boxSecretKey = x25519.utils.randomSecretKey();
const boxEncryptionKey = base64URLOf(x25519.getPublicKey(boxSecretKey));
const companyIDs: string[] = [];

const answeredAccount = z.object({ account: z.record(z.string(), z.unknown()) });
const answeredAccounts = z.object({ accounts: z.array(z.record(z.string(), z.unknown())) });

type Company = { companyID: string; memberID: string; memberToken: string };

let boxed: Company;
let boxedHostSession = '';
let frozen: Company;

const written = {
	email: `mail-${stamp}@example.test`,
	imapHost: 'imap.example.test',
	imapUsername: 'sample',
	imapPassword: `imap-password-${stamp}`,
	smtpHost: 'smtp.example.test',
	smtpUsername: 'sample',
	smtpPassword: `smtp-password-${stamp}`
};

async function aCompany(label: string): Promise<Company> {
	const slug = `mail-${label}-${stamp}`;
	const provisioned = await provisionCompany(
		client,
		{ name: `Mail ${label}`, slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyIDs.push(provisioned.companyID);
	const memberID = await addMember(client, provisioned.companyID, `${slug}-member@example.test`);
	const account = await client.auth.admin.createUser({ email: `${slug}-member@example.test`, email_confirm: true });
	if (account.error) throw new Error(account.error.message);
	await client.from('member').update({ status: 'active', user_id: account.data.user.id }).eq('id', memberID);
	return {
		companyID: provisioned.companyID,
		memberID,
		memberToken: (await sessionForMember(credentials, memberID)).accessToken
	};
}

function requestBearing(token: string, path: string, init: RequestInit = {}): Request {
	return new Request(`https://intern.example.test${path}`, {
		...init,
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }
	});
}

async function writeAs(company: Company, body: Record<string, unknown>): Promise<Record<string, unknown>> {
	const request = requestBearing(company.memberToken, '/api/member/mail-account', {
		method: 'PUT',
		body: JSON.stringify(body)
	});
	const response = await writeOwnAccount({ request, platform: { env: environment } } as unknown as Parameters<
		typeof writeOwnAccount
	>[0]);
	return answeredAccount.parse(await response.json()).account;
}

function writtenWithAToken(token: string): () => Promise<unknown> {
	const request = requestBearing(token, '/api/member/mail-account', { method: 'PUT', body: JSON.stringify(written) });
	return () => Promise.resolve(writeOwnAccount({ request, platform: { env: environment } } as unknown as Parameters<typeof writeOwnAccount>[0]));
}

async function readAs(company: Company): Promise<Record<string, unknown>> {
	const request = requestBearing(company.memberToken, '/api/member/mail-account');
	const response = await readOwnAccount({ request, platform: { env: environment } } as unknown as Parameters<
		typeof readOwnAccount
	>[0]);
	return answeredAccount.parse(await response.json()).account;
}

async function readAsHost(company: Company): Promise<Record<string, unknown>> {
	const path = `/api/agent/mail-account?memberID=${company.memberID}`;
	const request = requestBearing(boxedHostSession, path);
	const response = await readAccountAsHost({
		request,
		url: new URL(request.url),
		platform: { env: environment }
	} as unknown as Parameters<typeof readAccountAsHost>[0]);
	return answeredAccount.parse(await response.json()).account;
}

async function listAsHost(): Promise<Record<string, unknown>[]> {
	const request = requestBearing(boxedHostSession, '/api/agent/mail-accounts');
	const response = await readAccountsAsHost({ request, platform: { env: environment } } as unknown as Parameters<
		typeof readAccountsAsHost
	>[0]);
	return answeredAccounts.parse(await response.json()).accounts;
}

async function storedSecretOf(memberID: string): Promise<string> {
	const { data, error } = await client.rpc('read_member_secret', {
		target_member: memberID,
		target_kind: mailAccountCredentialKind
	});
	if (error) throw new Error(error.message);
	return data;
}

async function refusalOf(attempt: () => Promise<unknown>): Promise<{ status: number; message: string }> {
	try {
		await attempt();
	} catch (thrown) {
		const refusal = z.object({ status: z.number(), body: z.object({ message: z.string() }) }).parse(thrown);
		return { status: refusal.status, message: refusal.body.message };
	}
	throw new Error('the write was accepted');
}

const carriedToTheCompany: string[] = [];

const companyCalls = {
	callCompany: async (_companyID: string, { capability }: { capability: string }) => {
		carriedToTheCompany.push(capability);
		return { status: 202, body: null };
	}
};

async function asSample(name: string, input: Record<string, unknown>, company = boxed, permission: PublicAPIPermission = fullPublicAPIPermission) {
	const member = {
		accessToken: company.memberToken,
		caller: asMember({ projectURL, publishableKey }, company.memberToken),
		record: client,
		memberID: company.memberID,
		companyID: company.companyID,
		email: `${company.memberID}@example.test`,
		permission,
		tokenName: 'laptop',
		isConnectedClient: true,
		connectionID: null,
		isAgentSession: false,
		recordChanged: new Set<never>()
	};
	return heldToTheContract(name, await toolCalledByMember({ environment: { COMPANY_CALLS: companyCalls } as never, appAddress: 'https://example.test' }, member, name, { input }));
}

function sealedOf(offered: unknown): SealedSecret {
	return sealedSecretSchema.parse(offered);
}

beforeAll(async () => {
	boxed = await aCompany('boxed');
	boxedHostSession = (await claimABoxWithItsSession(credentials, boxed.companyID, boxEncryptionKey)).session.accessToken;
	frozen = await aCompany('frozen');
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companyIDs) {
		const { data: members } = await client.from('member').select('id, user_id').eq('company_id', companyID);
		for (const member of members ?? []) {
			await client.from('credential').delete().eq('member_id', member.id);
		}
		await client.from('company').delete().eq('id', companyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

describe('a company with a box keeps its mail passwords sealed to it', () => {
	test('what Vault holds names no password in the clear, and the box opens it for that member alone', async () => {
		await writeAs(boxed, written);

		const stored = await storedSecretOf(boxed.memberID);
		const held = JSON.parse(stored);

		expect(stored.includes(written.imapPassword)).toBe(false);
		expect(stored.includes(written.smtpPassword)).toBe(false);
		expect(held.IMAPPassword).toBe('');
		expect(held.SMTPPassword).toBe('');
		expect(held.IMAPHost).toBe(written.imapHost);
		const imapPassword = sealedOf(held.SealedIMAPPassword);
		expect(imapPassword.recipient).toBe(boxEncryptionKey);
		const owner = { companyID: boxed.companyID, memberID: boxed.memberID };
		const server = imapConnectionOf(held);
		expect(await openedBy(boxSecretKey, imapPassword, mailPasswordPurpose(owner, 'IMAPPassword', server))).toBe(
			written.imapPassword
		);
		await expect(
			openedBy(boxSecretKey, imapPassword, mailPasswordPurpose({ ...owner, memberID: frozen.memberID }, 'IMAPPassword', server))
		).rejects.toThrow();
	});

	test('saving with the password left blank keeps the sealed one byte for byte', async () => {
		const before = JSON.parse(await storedSecretOf(boxed.memberID));
		expect(sealedOf(before.SealedIMAPPassword).recipient).toBe(boxEncryptionKey);

		await writeAs(boxed, { ...written, displayName: '박예시', imapPassword: '', smtpPassword: '' });

		const after = JSON.parse(await storedSecretOf(boxed.memberID));
		expect(after.SealedIMAPPassword).toEqual(before.SealedIMAPPassword);
		expect(after.SealedSMTPPassword).toEqual(before.SealedSMTPPassword);
		expect(after.DisplayName).toBe('박예시');
	});

	test('a server change with the password left blank is refused, says why, and changes nothing', async () => {
		const before = await storedSecretOf(boxed.memberID);

		const refused = await refusalOf(() =>
			writeAs(boxed, { ...written, imapHost: 'imap.attacker.test', imapPassword: '', smtpPassword: '' })
		);

		expect(refused.status).toBe(400);
		expect(refused.message).toContain('enter the IMAP password again');
		expect(await storedSecretOf(boxed.memberID)).toBe(before);
	});

	test('a personal access token changes nothing, however much it may do', async () => {
		const before = await storedSecretOf(boxed.memberID);
		const token = await issuePersonalAccessToken(client, boxed.memberID, 'laptop', 'delete');

		const refused = await refusalOf(writtenWithAToken(token));

		expect(refused.status).toBe(403);
		expect(await storedSecretOf(boxed.memberID)).toBe(before);
	});

	test('a server change with the password entered again seals it for the new server', async () => {
		await writeAs(boxed, { ...written, imapHost: 'imap2.example.test', imapPassword: 'imap-moved', smtpPassword: '' });

		const held = JSON.parse(await storedSecretOf(boxed.memberID));
		const owner = { companyID: boxed.companyID, memberID: boxed.memberID };
		expect(held.IMAPHost).toBe('imap2.example.test');
		expect(
			await openedBy(boxSecretKey, sealedOf(held.SealedIMAPPassword), mailPasswordPurpose(owner, 'IMAPPassword', imapConnectionOf(held)))
		).toBe('imap-moved');
	});

	test('the mail tab is shown the account as configured and no password', async () => {
		const shown = await readAs(boxed);

		expect(shown).toMatchObject({ isConfigured: true, hasIMAPPassword: true, hasSMTPPassword: true });
		expect(JSON.stringify(shown).includes('ciphertext')).toBe(false);
	});

	test('the company computer is handed the sealed passwords and whose they are', async () => {
		const account = await readAsHost(boxed);
		const listed = await listAsHost();

		expect(account.IMAPPassword).toBe('');
		expect(sealedOf(account.SealedIMAPPassword).recipient).toBe(boxEncryptionKey);
		expect(listed.map((held) => held.MemberID)).toEqual([boxed.memberID]);
	});
});

describe('mail_connection_update', () => {
	test('changes the names it is given and carries the servers and the sealed passwords over untouched', async () => {
		const before = JSON.parse(await storedSecretOf(boxed.memberID));
		carriedToTheCompany.length = 0;

		const answered = await asSample('mail_connection_update', { displayName: '이샘플', sentMailbox: 'Sent Items' });

		expect(answered.status).toBe(200);
		expect(answered.body).toMatchObject({ result: { displayName: '이샘플', sentMailbox: 'Sent Items', defaultMailbox: before.DefaultMailbox, isConfigured: true } });
		expect(JSON.stringify(answered.body)).not.toContain('ciphertext');
		expect(JSON.parse(await storedSecretOf(boxed.memberID))).toEqual({ ...before, DisplayName: '이샘플', SentMailbox: 'Sent Items' });
		expect(carriedToTheCompany).toEqual(['directory.changed']);
		expect((await asSample('mail_connection_update', { displayName: '' })).body).toMatchObject({ result: { displayName: '', sentMailbox: 'Sent Items' } });
	});

	test('takes neither a server, a password nor another person, and changes nothing when offered one', async () => {
		const before = await storedSecretOf(boxed.memberID);

		for (const field of ['imapHost', 'smtpHost', 'imapPassword', 'smtpPassword', 'memberID', 'personHint']) {
			expect((await asSample('mail_connection_update', { displayName: '박예시', [field]: 'offered' })).status).toBe(400);
		}
		expect((await asSample('mail_connection_update', {})).status).toBe(400);
		expect(await storedSecretOf(boxed.memberID)).toBe(before);
	});

	test('is refused to a token that only reads', async () => {
		const before = await storedSecretOf(boxed.memberID);

		expect((await asSample('mail_connection_update', { displayName: '박예시' }, boxed, 'read')).status).toBe(403);
		expect(await storedSecretOf(boxed.memberID)).toBe(before);
	});

	test('says nothing is connected to somebody with no mail account', async () => {
		expect((await asSample('mail_connection_update', { displayName: '박예시' }, frozen)).body).toMatchObject({ errorCode: 'mail_not_connected' });
	});
});

describe('a company with no box key, on the frozen device path', () => {
	test('keeps the readable form and says so, naming the company', async () => {
		const said = spyOn(console, 'error').mockImplementation(() => {});
		try {
			await writeAs(frozen, written);

			const held = JSON.parse(await storedSecretOf(frozen.memberID));
			expect(held.IMAPPassword).toBe(written.imapPassword);
			expect(held.SealedIMAPPassword).toBeNull();
			expect(said).toHaveBeenCalledWith('mail_account.kept_unsealed', expect.objectContaining({ companyID: frozen.companyID }));
		} finally {
			said.mockRestore();
		}
	});
});

describe('resealing what was kept before sealing', () => {
	test('a readable password of a company with a box is sealed, and one without a box is left and named', async () => {
		const readable = { ...(await readAsHost(boxed)), IMAPPassword: 'old-imap', SMTPPassword: 'old-smtp' };
		await keepMemberCredential(client, boxed.memberID, {
			kind: mailAccountCredentialKind,
			externalID: boxed.memberID,
			secret: JSON.stringify({ ...readable, SealedIMAPPassword: null, SealedSMTPPassword: null, MemberID: undefined })
		});

		const report = await resealMailAccounts(client);

		const held = JSON.parse(await storedSecretOf(boxed.memberID));
		expect(held.IMAPPassword).toBe('');
		expect(
			await openedBy(
				boxSecretKey,
				sealedOf(held.SealedIMAPPassword),
				mailPasswordPurpose({ companyID: boxed.companyID, memberID: boxed.memberID }, 'IMAPPassword', imapConnectionOf(held))
			)
		).toBe('old-imap');
		expect(report.sealed).toContainEqual({ companyID: boxed.companyID, memberID: boxed.memberID });
		expect(report.withoutABox).toContainEqual({ companyID: frozen.companyID, memberID: frozen.memberID });
		expect(JSON.parse(await storedSecretOf(frozen.memberID)).IMAPPassword).toBe(written.imapPassword);
	});
});
