import { afterAll, beforeAll, expect, test } from 'bun:test';
import { SQL } from 'bun';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';
import { emptyTheSharedFolder } from '../../scripts/empty-the-shared-folder';
import { assetBucket } from '../../src/lib/file-store/address';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import { projectURL, serviceRoleKey } from '../support/supabase-environment';

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const store = client.storage.from(assetBucket);
const slug = `shared-folder-${Date.now()}`;
const picture = new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' });

let companyID = '';
let memberID = '';
let shown = '';
let copies: string[] = [];
let unnamedAttachment = '';
let namedAttachment = '';
let putThereByHand = '';
let documentInTheDataRoom = '';

async function showAsBeforeTheMigration(path: string): Promise<void> {
	const database = new SQL(localDatabaseURL, { max: 1 });
	await database`set session_replication_role = replica`;
	await database`update public.member set profile_image = ${path} where id = ${memberID}`;
	await database.close();
}

async function pathShown(): Promise<string> {
	const { data } = await client.from('member').select('profile_image').eq('id', memberID).single<{ profile_image: string }>();
	return data?.profile_image ?? '';
}

async function isStored(path: string): Promise<boolean> {
	return (await store.exists(path)).data;
}

async function areStored(paths: string[]): Promise<boolean[]> {
	return Promise.all(paths.map(isStored));
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Shared Folder Company', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	memberID = provisioned.adminMemberID;
	const shared = `${companyID}/shared`;
	shown = `${shared}/member/${'a'.repeat(64)}.png`;
	copies = [`${shared}/transfer/${'b'.repeat(64)}`, `${shared}/person-picture/${'c'.repeat(64)}.png`, `${shared}/member/${'d'.repeat(64)}.png`];
	unnamedAttachment = `${shared}/attachment/${'e'.repeat(64)}.png`;
	namedAttachment = `${shared}/attachment/${'f'.repeat(64)}.png`;
	putThereByHand = `${shared}/downloads/sample.png`;
	documentInTheDataRoom = `${companyID}/dataroom/X/sample.png`;
	for (const path of [shown, ...copies, unnamedAttachment, namedAttachment, putThereByHand, documentInTheDataRoom]) {
		const { error } = await store.upload(path, picture);
		if (error) throw new Error(error.message);
	}
	await showAsBeforeTheMigration(shown);
}, networkHookTimeout);

afterAll(async () => {
	if (!companyID) return;
	await store.remove([shown, await pathShown(), ...copies, unnamedAttachment, namedAttachment, putThereByHand, documentInTheDataRoom]);
	await client.from('company').delete().eq('id', companyID);
}, networkHookTimeout);

function ofThisCompany(paths: { path: string }[]): string[] {
	return paths.map(({ path }) => path).filter((path) => path.startsWith(companyID));
}

test('a dry run counts what it would move and remove, and touches nothing', async () => {
	const report = await emptyTheSharedFolder(client, { isDryRun: true });

	expect(ofThisCompany(report.moved)).toEqual([shown]);
	expect(ofThisCompany([...report.removed.values()].flat()).toSorted()).toEqual([shown, ...copies].toSorted());
	expect(ofThisCompany(report.left)).toEqual([unnamedAttachment, namedAttachment, putThereByHand]);
	expect(await pathShown()).toBe(shown);
	expect(await areStored([shown, ...copies])).toEqual([true, true, true, true]);
});

test('the picture shown becomes a file the company reads, the copies go, and no attachment is touched unconfirmed', async () => {
	await emptyTheSharedFolder(client, { isDryRun: false });

	const path = await pathShown();
	expect(path.startsWith(`${companyID}/file/`)).toBe(true);
	const { data } = await client.from('file').select('is_only_copy, file_reader(circle_id, member_id)').eq('path', path).single();
	expect(data).toEqual({ is_only_copy: true, file_reader: [{ circle_id: null, member_id: null }] });
	expect(await (await store.download(path)).data?.bytes()).toEqual(await picture.bytes());
	expect(await areStored([shown, ...copies])).toEqual([false, false, false, false]);
	expect(await areStored([unnamedAttachment, namedAttachment, putThereByHand, documentInTheDataRoom])).toEqual([true, true, true, true]);
});

test('run again, it moves nothing, and removes only the attachment no message names', async () => {
	const path = await pathShown();
	const attachmentsNamedByMessages = `[["imeta", "url https://store.example.test/storage/v1/object/asset/${namedAttachment}"]]`;
	const report = await emptyTheSharedFolder(client, { isDryRun: false, attachmentsNamedByMessages });

	expect(ofThisCompany(report.moved)).toEqual([]);
	expect(await pathShown()).toBe(path);
	expect(await areStored([path, unnamedAttachment, namedAttachment, putThereByHand])).toEqual([true, false, true, true]);
});
