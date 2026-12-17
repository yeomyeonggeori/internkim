import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { asMember, controlPlane, hostSessionOfCompany, provisionCompany } from '../../src/lib/server/control-plane';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { fileRecordOf } from '../../../host/relay/file-record';
import { countingNamedAttachments, namedAttachmentsRecordOf, namingRecordOf } from '../../../host/relay/attachment-naming';
import { FileCopies } from '../../../host/relay/file-copies';
import { claimABoxWithItsSession, releaseTheClaimedBox, type ClaimedBoxWithSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

const client = controlPlane({ projectURL, serviceRoleKey });
const database = new SQL(localDatabaseURL);
const stamp = Date.now();
const digests = ['1', '2'].map((mark) => mark.repeat(56) + String(stamp).slice(-8));
const [reusedDigest, unheardDigest] = ['3', '4'].map((mark) => mark.repeat(56) + String(stamp).slice(-8));
const paths: string[] = [];
let companyID = '';
let box: ClaimedBoxWithSession;

async function aFreshRelaySession() {
	return hostSessionOfCompany({ projectURL, serviceRoleKey, signingKey }, companyID, { fleetID: box.publicKey });
}

async function aFreshRelay() {
	return asMember({ projectURL, publishableKey }, (await aFreshRelaySession()).accessToken);
}

async function storedCopy(): Promise<string> {
	const path = `${companyID}/file/${crypto.randomUUID()}`;
	const uploaded = await client.storage.from('asset').upload(path, new Blob(['attachment!!']), { contentType: 'text/plain' });
	if (uploaded.error) throw new Error(uploaded.error.message);
	paths.push(path);
	return path;
}

async function stays(path: string): Promise<boolean> {
	const [row] = await database`select internal.file_kept_until(name, created_at) = 'infinity' as stays from storage.objects where bucket_id = 'asset' and name = ${path}`;
	return row.stays;
}

beforeAll(async () => {
	const company = await provisionCompany(
		client,
		{ name: 'Named files', slug: `named-${stamp}`, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`named-${stamp}-admin@example.test`
	);
	companyID = company.companyID;
	box = await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID);
	await database`select vault.create_secret('1000', 'file_included_bytes')`;
	await database`update public.company set subscription_status = 'active', subscription_status_at = now() where id = ${companyID}`;
	const relay = await aFreshRelay();
	for (const digest of digests) await fileRecordOf(relay).keep(await storedCopy(), digest, true);
});

afterAll(async () => {
	await database`delete from vault.secrets where name = 'file_included_bytes'`;
	await client.storage.from('asset').remove(paths);
	await releaseTheClaimedBox(client, companyID, box);
	await client.from('company').delete().eq('id', companyID);
	await database.close();
});

describe('a kept attachment and the messages that name it', () => {
	test('is kept once a message names it, in a conversation nobody is told about as much as any other', async () => {
		const relay = namingRecordOf(await aFreshRelay());
		expect(await stays(paths[0])).toBe(false);
		await relay.name({ conversationID: 'dm-1', messageID: 'message-1', digests });
		await relay.name({ conversationID: 'a-room-no-watcher-is-in', messageID: 'message-2', digests: [digests[1]] });
		expect(await stays(paths[0])).toBe(true);
		expect(await stays(paths[1])).toBe(true);
	});

	test('a relay that restarted after the message was sent lets a dropped file go and keeps the one another message names', async () => {
		const restarted = namingRecordOf(await aFreshRelay());
		await restarted.name({ conversationID: 'dm-1', messageID: 'message-1', digests: [digests[0]] });
		expect(await stays(paths[0])).toBe(true);
		expect(await stays(paths[1])).toBe(true);
	});

	test('deleting the last message that names a file lets it go to the ordinary cleanup', async () => {
		const restarted = namingRecordOf(await aFreshRelay());
		await restarted.name({ conversationID: 'a-room-no-watcher-is-in', messageID: 'message-2', digests: [] });
		expect(await stays(paths[1])).toBe(false);
		await restarted.name({ conversationID: 'dm-1', messageID: 'message-1', digests: [] });
		expect(await stays(paths[0])).toBe(false);
	});

	test('a copy that existed before its message named it is kept once the message names it', async () => {
		const session = await aFreshRelaySession();
		const relay = asMember({ projectURL, publishableKey }, session.accessToken);
		const path = await storedCopy();
		await fileRecordOf(relay).keep(path, reusedDigest, false);
		const copies = new FileCopies({
			companyID,
			access: { projectURL, apiKey: publishableKey, accessToken: async () => session.accessToken },
			record: fileRecordOf(relay),
			report: () => undefined
		});
		const unread = async () => {
			throw new Error('the relay reuses the copy it holds and reads nothing');
		};
		await copies.opened({ digest: reusedDigest, read: unread, isMessengerAttachment: true });
		expect(await stays(path)).toBe(false);
		await namingRecordOf(relay).name({ conversationID: 'dm-1', messageID: 'message-3', digests: [reusedDigest] });
		expect(await stays(path)).toBe(true);
	});

	test('the daily count lets go of a file whose deletion nobody heard and keeps one whose post nobody heard', async () => {
		const relay = await aFreshRelay();
		const unheard = await storedCopy();
		await fileRecordOf(relay).keep(unheard, unheardDigest, true);
		await database`update public.file_message_name set named_at = now() - interval '1 hour' where company_id = ${companyID}`;
		const reported: string[] = [];
		const count = countingNamedAttachments(namedAttachmentsRecordOf(relay), async () => [unheardDigest], (line) => reported.push(line));
		await count();
		expect(reported).toEqual(['the record let go of 1 attachments no live message names and named 1 it had missed']);
		expect(await stays(paths[2])).toBe(false);
		expect(await stays(unheard)).toBe(true);
	});
});
