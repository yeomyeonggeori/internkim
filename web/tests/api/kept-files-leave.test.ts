import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { asMember, controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { sendKeptFileNotices } from '../../../supabase/functions/_shared/kept-file-notice.ts';
import { letFilesGo, releaseHolds, releaseKeptFiles } from '../../../supabase/functions/_shared/let-files-go.ts';
import type { NoticeMail } from '../../../supabase/functions/_shared/notice-mail.ts';
import { tellTheOperator } from '../../../supabase/functions/_shared/release-hold-alert.ts';
import { fileRecordOf } from '../../../host/relay/file-record';
import { namingRecordOf } from '../../../host/relay/attachment-naming';
import { confirmKeptAttachments, keptAttachmentRecordOf } from '../../../host/relay/kept-attachments';
import { claimABoxWithItsSession, releaseTheClaimedBox, type ClaimedBoxWithSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const client = controlPlane({ projectURL, serviceRoleKey });
const database = new SQL(localDatabaseURL);
const stamp = Date.now();
const administrator = `kept-${stamp}-admin@example.test`;
const digest = 'f'.repeat(56) + String(stamp).slice(-8);
const standIn: NoticeMail[] = [];
let companyID = '';
let box: ClaimedBoxWithSession;
let objectPath = '';

const sendToTheStandIn = async (mail: NoticeMail) => void standIn.push(mail);

function asTheBox() {
	return asMember({ projectURL, publishableKey }, box.session.accessToken);
}

async function noticesSent(): Promise<string[]> {
	const sentBefore = standIn.length;
	await sendKeptFileNotices(client, sendToTheStandIn);
	return standIn.slice(sentBefore).map((mail) => mail.to);
}

beforeAll(async () => {
	const company = await provisionCompany(
		client,
		{ name: 'Kept files', slug: `kept-${stamp}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		administrator
	);
	companyID = company.companyID;
	box = await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID);
	await database`select vault.create_secret('1000', 'file_included_bytes')`;
	await database`update public.company set subscription_status = 'active', subscription_status_at = now() where id = ${companyID}`;
	await database`update public.member set status = 'active' where company_id = ${companyID} and email = ${administrator}`;
	objectPath = `${companyID}/file/${crypto.randomUUID()}`;
	const uploaded = await client.storage.from('asset').upload(objectPath, new Blob(['attachment!!']), { contentType: 'text/plain' });
	if (uploaded.error) throw new Error(uploaded.error.message);
});

afterAll(async () => {
	await database`delete from vault.secrets where name = 'file_included_bytes'`;
	await client.storage.from('asset').remove([objectPath]);
	await releaseTheClaimedBox(client, companyID, box);
	await client.from('company').delete().eq('id', companyID);
	await database.close();
});

describe('a messenger attachment kept within the plan', () => {
	test('is kept for good when the company computer registers it as a messenger attachment', async () => {
		await fileRecordOf(asTheBox()).keep(objectPath, digest, true);
		await namingRecordOf(asTheBox()).name({ conversationID: 'conversation-1', messageID: 'message-1', digests: [digest] });
		const [row] = await database`select internal.file_kept_until(name, created_at) = 'infinity' as stays from storage.objects where bucket_id = 'asset' and name = ${objectPath}`;
		expect(row.stays).toBe(true);
	});

	test('is announced to every administrator three times once the subscription ended, and recorded', async () => {
		await database`update public.company set subscription_status = 'canceled', subscription_status_at = now() - interval '100 days' where id = ${companyID}`;
		expect(await noticesSent()).toEqual([administrator]);
		expect(await noticesSent()).toEqual([administrator]);
		expect(await noticesSent()).toEqual([]);
		await database`update public.file_notice set leaves_at = now() + interval '6 days' where company_id = ${companyID} and kind = 'a_month_before'`;
		expect(await noticesSent()).toEqual([administrator]);
		const recorded = await database`select kind from public.file_notice where company_id = ${companyID} order by sent_at, kind`;
		expect(recorded.map((row: { kind: string }) => row.kind).sort()).toEqual(['a_month_before', 'a_week_before', 'ended']);
	});

	test('stays, and says why, until the company computer confirms it holds the bytes', async () => {
		await database`update public.file_notice set leaves_at = now() - interval '1 minute' where company_id = ${companyID}`;
		expect(await releaseKeptFiles(client)).toBe(0);
		const holds = (await releaseHolds(client)).filter((hold) => hold.company_id === companyID);
		expect(holds.map((hold) => hold.reason)).toEqual(['the_computer_has_not_confirmed']);
		const toldOperator: NoticeMail[] = [];
		const tellTheStandIn = async (mail: NoticeMail) => void toldOperator.push(mail);
		await tellTheOperator(client, tellTheStandIn, 'operator@example.test');
		await tellTheOperator(client, tellTheStandIn, 'operator@example.test');
		const aboutThisCompany = toldOperator.filter((mail) => mail.text.includes(companyID));
		expect(aboutThisCompany.map((mail) => mail.to)).toEqual(['operator@example.test']);
		expect(aboutThisCompany[0].subject).toContain('the_computer_has_not_confirmed');
	});

	test('leaves storage once the computer confirmed it', async () => {
		const record = keptAttachmentRecordOf(asTheBox());
		expect(await confirmKeptAttachments(record, async () => [])).toBe(0);
		expect(await releaseKeptFiles(client)).toBe(0);
		const askedAbout: string[][] = [];
		const heldOnDisk = async (digests: string[]) => {
			askedAbout.push(digests);
			return digests;
		};
		expect(await confirmKeptAttachments(record, heldOnDisk)).toBe(1);
		expect(askedAbout).toEqual([[digest]]);
		expect(await releaseKeptFiles(client)).toBe(1);
		expect((await releaseHolds(client)).filter((hold) => hold.company_id === companyID)).toEqual([]);
		await database`update storage.objects set created_at = now() - interval '8 days' where bucket_id = 'asset' and name = ${objectPath}`;
		await letFilesGo(client);
		expect((await client.storage.from('asset').info(objectPath)).data).toBeNull();
	});
});
