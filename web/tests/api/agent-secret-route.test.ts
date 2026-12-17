import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { addMember, controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { keyringOf } from '../../src/lib/server/box';
import { base64URLOf, boxSealingSuite } from '../../src/lib/company/seal-to-box';
import { SecretBindingKind, SecretOwner, sealSecretField } from '../../src/lib/secret/secret';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

mock.module('$env/dynamic/private', () => ({ env: environment }));

const { GET: readAsHost, PUT: writeAsHost } = await import('../../src/routes/api/agent/secret/+server');

type Company = { companyID: string; adminEmail: string; adminID: string; hostSession: string; sealingKey: string };

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const stamp = Date.now();
const binding = { kind: SecretBindingKind.Host, target: 'oauth.example.com' };
const companyIDs: string[] = [];

let hosted: Company;
let elsewhere: Company;
let holderEmail = '';
let holderID = '';

async function aCompany(label: string): Promise<Company> {
	const slug = `agent-secret-${label}-${stamp}`;
	const adminEmail = `${slug}-admin@example.test`;
	const provisioned = await provisionCompany(client, { name: `Agent secret ${label}`, slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' }, adminEmail);
	companyIDs.push(provisioned.companyID);
	const claimed = await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, provisioned.companyID, await freshSealingKey());
	const keyring = await keyringOf(client, provisioned.companyID);
	if (!keyring) throw new Error(`no keyring for ${provisioned.companyID}`);
	return { companyID: provisioned.companyID, adminEmail, adminID: provisioned.adminMemberID, hostSession: claimed.session.accessToken, sealingKey: keyring.sealingKey };
}

async function freshSealingKey(): Promise<string> {
	const pair = await boxSealingSuite.kem.generateKeyPair();
	return base64URLOf(new Uint8Array(await boxSealingSuite.kem.serializePublicKey(pair.publicKey)));
}

beforeAll(async () => {
	hosted = await aCompany('hosted');
	elsewhere = await aCompany('elsewhere');
	holderEmail = `agent-secret-holder-${stamp}@example.test`;
	holderID = await addMember(client, hosted.companyID, holderEmail);
}, networkHookTimeout);

afterAll(async () => {
	for (const companyID of companyIDs) await client.from('company').delete().eq('id', companyID);
}, networkHookTimeout);

function asHost(company: Company, path: string, init: RequestInit = {}): Request {
	return new Request(`https://intern.example.test/api/agent/secret${path}`, {
		...init,
		headers: { authorization: `Bearer ${company.hostSession}`, 'content-type': 'application/json' }
	});
}

type Answer = { status: number; body: unknown };

async function answerOf(handler: typeof readAsHost, request: Request): Promise<Answer> {
	try {
		const response = await handler({ request, url: new URL(request.url), platform: { env: environment } } as unknown as Parameters<typeof handler>[0]);
		return { status: response.status, body: await response.json() };
	} catch (thrown) {
		if (!isHttpError(thrown)) throw thrown;
		return { status: thrown.status, body: thrown.body };
	}
}

function read(company: Company, query: Record<string, string>): Promise<Answer> {
	return answerOf(readAsHost, asHost(company, `?${new URLSearchParams(query)}`));
}

async function keep(company: Company, write: Record<string, unknown>): Promise<Answer> {
	return answerOf(writeAsHost, asHost(company, '', { method: 'PUT', body: JSON.stringify(write) }));
}

async function sealedGrant(company: Company, owner: SecretOwner, ownerMemberID: string, sealingKey = company.sealingKey): Promise<Record<string, unknown>> {
	const sealing = { companyID: company.companyID, memberID: ownerMemberID, sealingKey };
	const sealed = await sealSecretField('sample-refresh-token', sealing, { owner, name: 'calendar', binding }, 'refresh token');
	return { owner, name: 'calendar', bindingKind: binding.kind, bindingTarget: binding.target, plainFields: [], secretFields: [{ label: 'refresh token', sealed }] };
}

describe('a requester\'s secret the host keeps', () => {
	test('is written sealed and read back by its name or by where it is bound, naming the member the seal names', async () => {
		const kept = await keep(hosted, { email: holderEmail, ...(await sealedGrant(hosted, SecretOwner.Requester, holderID)) });
		const byName = await read(hosted, { email: holderEmail, owner: SecretOwner.Requester, name: 'calendar' });
		const byBinding = await read(hosted, { email: holderEmail.toUpperCase(), owner: SecretOwner.Requester, bindingKind: binding.kind, bindingTarget: 'OAuth.Example.com' });

		expect(kept.status).toBe(200);
		expect(byName.body).toMatchObject({ ownerID: holderID, secrets: [{ name: 'calendar', purpose: '', bindingTarget: binding.target, secretFields: [{ label: 'refresh token' }] }] });
		expect(byBinding.body).toEqual(byName.body);
	});

	test('keeps the purpose it was entered for when the host writes it again', async () => {
		await keep(hosted, { email: holderEmail, purpose: '캘린더 연결', ...(await sealedGrant(hosted, SecretOwner.Requester, holderID)) });
		await keep(hosted, { email: holderEmail, ...(await sealedGrant(hosted, SecretOwner.Requester, holderID)) });

		const rewritten = await read(hosted, { email: holderEmail, owner: SecretOwner.Requester, name: 'calendar' });

		expect(rewritten.body).toMatchObject({ secrets: [{ purpose: '캘린더 연결' }] });
	});

	test('is no one else\'s, nor the company\'s, nor any other company\'s', async () => {
		const byTheAdministrator = await read(hosted, { email: hosted.adminEmail, owner: SecretOwner.Requester, name: 'calendar' });
		const asTheCompanys = await read(hosted, { email: holderEmail, owner: SecretOwner.Company, name: 'calendar' });
		const byAnotherCompanysHost = await read(elsewhere, { email: holderEmail, owner: SecretOwner.Requester, name: 'calendar' });

		expect(byTheAdministrator.body).toEqual({ ownerID: hosted.adminID, secrets: [] });
		expect(asTheCompanys.body).toMatchObject({ ownerID: hosted.companyID, secrets: [] });
		expect(byAnotherCompanysHost.status).toBe(404);
	});

	test('sealed to a key other than the company key, or asked for by neither name nor binding, is refused', async () => {
		const misSealed = await keep(hosted, { email: holderEmail, ...(await sealedGrant(hosted, SecretOwner.Requester, holderID, await freshSealingKey())) });
		const unnamed = await read(hosted, { email: holderEmail, owner: SecretOwner.Requester });

		expect(misSealed.status).toBe(400);
		expect(unnamed.status).toBe(400);
	});
});

describe('the company\'s secret the host keeps', () => {
	test('is written only for an administrator, and read for any member as the company\'s', async () => {
		const byAMember = await keep(hosted, { email: holderEmail, ...(await sealedGrant(hosted, SecretOwner.Company, holderID)) });
		const byAnAdministrator = await keep(hosted, { email: hosted.adminEmail, ...(await sealedGrant(hosted, SecretOwner.Company, hosted.adminID)) });
		const readByAMember = await read(hosted, { email: holderEmail, owner: SecretOwner.Company, bindingKind: binding.kind, bindingTarget: binding.target });

		expect(byAMember.status).toBe(403);
		expect(byAnAdministrator.status).toBe(200);
		expect(readByAMember.body).toMatchObject({ ownerID: hosted.companyID, secrets: [{ name: 'calendar' }] });
	});

	test('is answered with why a member may not enter it, before any page asks them to', async () => {
		const askedByAMember = await read(hosted, { email: holderEmail, owner: SecretOwner.Company, name: 'calendar' });
		const askedByAnAdministrator = await read(hosted, { email: hosted.adminEmail, owner: SecretOwner.Company, name: 'calendar' });

		expect(askedByAMember.body).toMatchObject({ keepRefusal: "only an administrator may enter or delete the company's secrets" });
		expect(askedByAnAdministrator.body).not.toHaveProperty('keepRefusal');
	});
});
