import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addMember, asMember, controlPlane, provisionCompany, sessionForMember } from '../../src/lib/server/control-plane';
import { originalPath, derivedPath } from '../../src/lib/data-room/storage-path';
import { newUploadPath } from '../../src/lib/file-store/address';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { documentFileResponse } = await import('../../src/lib/server/data-room-file');
const { uploadPlaceAt } = await import('../../src/lib/server/public-api/upload-place');
const { AccessRefused } = await import('../../src/lib/server/public-api/refusal');

type FiledCompany = { companyID: string; adminID: string; documentID: string };

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `data-room-file-${Date.now()}`;
const title = '분기 보고서 (최종)';
const derivedName = '요약 (최종 본).txt';
const originalText = 'the quarterly report';
const derivedText = 'the summary of the quarterly report';
const filedCompanies: FiledCompany[] = [];
let ours: FiledCompany;
let theirs: FiledCompany;
let colleagueID = '';
let admin: SupabaseClient;
let colleague: SupabaseClient;

async function signedInMember(memberID: string, email: string): Promise<SupabaseClient> {
	const { data, error } = await client.auth.admin.createUser({ email, email_confirm: true });
	if (error) throw new Error(`${email} could not be created: ${error.message}`);
	await client.from('member').update({ user_id: data.user.id, status: 'active' }).eq('id', memberID);
	const session = await sessionForMember({ projectURL, serviceRoleKey, signingKey }, memberID);
	return asMember({ projectURL, publishableKey }, session.accessToken);
}

async function upload(path: string, text: string): Promise<void> {
	const { error } = await client.storage.from('asset').upload(path, new TextEncoder().encode(text), { contentType: 'text/plain' });
	if (error) throw new Error(`${path} could not be uploaded: ${error.message}`);
}

async function filedCompany(name: string): Promise<FiledCompany> {
	const companySlug = `${slug}-${name}`;
	const provisioned = await provisionCompany(
		client,
		{ name: `Data Room File ${name}`, slug: companySlug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${companySlug}-admin@example.test`
	);
	const documentID = crypto.randomUUID();
	const storagePath = originalPath({ companyID: provisioned.companyID, categoryCode: 'CR', documentID }, 'report.txt', [title]);
	await upload(storagePath, originalText);
	await upload(derivedPath(storagePath, documentID, derivedName), derivedText);
	const { error } = await client.from('company_document').insert({
		id: documentID, company_id: provisioned.companyID, kind: 'internal', document_type: 'report', title, category_code: 'CR', storage_path: storagePath
	});
	if (error) throw new Error(`the document of ${name} could not be filed: ${error.message}`);
	const filed = { companyID: provisioned.companyID, adminID: provisioned.adminMemberID, documentID };
	filedCompanies.push(filed);
	return filed;
}

function asked(caller: SupabaseClient, companyID: string, query: Record<string, string>, mayDownload = true) {
	const url = new URL('http://localhost/api/v1/data-room/file');
	for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
	return { caller, companyID, url, viewer: 'Data room file test', mayDownload };
}

async function refusalStatusOf(answer: Promise<unknown>): Promise<number> {
	const thrown = await answer.then(
		() => null,
		(reason: unknown) => reason
	);
	if (!isHttpError(thrown)) throw new Error(`expected a refusal, got ${String(thrown)}`);
	return thrown.status;
}

async function addressOf(answer: Promise<Response>): Promise<string> {
	const body: unknown = await (await answer).json();
	if (typeof body !== 'object' || body === null || !('downloadURL' in body) || typeof body.downloadURL !== 'string') {
		throw new Error('the answer carries no downloadURL');
	}
	return body.downloadURL;
}

beforeAll(async () => {
	ours = await filedCompany('ours');
	theirs = await filedCompany('theirs');
	admin = await signedInMember(ours.adminID, `${slug}-ours-admin@example.test`);
	colleagueID = await addMember(client, ours.companyID, `${slug}-colleague@example.test`);
	colleague = await signedInMember(colleagueID, `${slug}-colleague@example.test`);
}, networkHookTimeout);

afterAll(async () => {
	for (const company of filedCompanies) {
		const { data: members } = await client.from('member').select('user_id').eq('company_id', company.companyID);
		await client.from('company').delete().eq('id', company.companyID);
		for (const member of members ?? []) {
			if (member.user_id) await client.auth.admin.deleteUser(member.user_id);
		}
	}
}, networkHookTimeout);

describe('a data room file', () => {
	test('is answered to a member of its company as an address that opens it', async () => {
		const address = await addressOf(documentFileResponse(asked(admin, ours.companyID, {}), ours.documentID));

		expect(await (await fetch(address)).text()).toBe(originalText);
	});

	test('keeps a Korean derived file name with spaces and parentheses', async () => {
		const address = await addressOf(documentFileResponse(asked(admin, ours.companyID, { fileName: derivedName }), ours.documentID));

		expect(await (await fetch(address)).text()).toBe(derivedText);
	});

	test('downloads under its Korean title', async () => {
		const thrown = await documentFileResponse(asked(admin, ours.companyID, { download: '1' }), ours.documentID).catch((reason: unknown) => reason);
		if (!isRedirect(thrown)) throw new Error(`expected a redirect, got ${String(thrown)}`);
		const downloaded = await fetch(thrown.location);

		expect(thrown.status).toBe(302);
		expect(downloaded.headers.get('content-disposition')).toContain(encodeURIComponent(`${title}.txt`));
		expect(await downloaded.text()).toBe(originalText);
	});

	test("is refused to a member of another company, whichever company they name", async () => {
		expect(await refusalStatusOf(documentFileResponse(asked(admin, theirs.companyID, {}), theirs.documentID))).toBe(404);
		expect(await refusalStatusOf(documentFileResponse(asked(admin, ours.companyID, {}), theirs.documentID))).toBe(404);
	});

	test('refuses what it cannot answer with the status that says why', async () => {
		expect(await refusalStatusOf(documentFileResponse(asked(admin, ours.companyID, {}), 'not-a-document'))).toBe(404);
		expect(await refusalStatusOf(documentFileResponse(asked(admin, ours.companyID, { fileName: '../report.txt' }), ours.documentID))).toBe(400);
		expect(await refusalStatusOf(documentFileResponse(asked(admin, ours.companyID, { fileName: 'never-made.txt' }), ours.documentID))).toBe(404);
		expect(await refusalStatusOf(documentFileResponse(asked(admin, ours.companyID, { download: '1' }, false), ours.documentID))).toBe(403);
	});
});

describe('an upload place', () => {
	test("is handed to a member in their own upload folder, and takes the file", async () => {
		const place = await uploadPlaceAt(colleague, newUploadPath(ours.companyID, colleagueID));
		const put = await fetch(place.uploadURL, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'kept for a moment' });

		expect(put.ok).toBe(true);
	});

	test("is refused in another member's folder or another company's", async () => {
		for (const storagePath of [newUploadPath(ours.companyID, ours.adminID), newUploadPath(theirs.companyID, colleagueID)]) {
			const thrown = await uploadPlaceAt(colleague, storagePath).catch((reason: unknown) => reason);

			expect(thrown).toBeInstanceOf(AccessRefused);
		}
	});
});
