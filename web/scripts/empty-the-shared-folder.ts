import type { SupabaseClient } from '@supabase/supabase-js';
import { assetBucket, digestOf, newFilePath } from '../src/lib/file-store/address';
import { controlPlane } from '../src/lib/server/control-plane';
import { readAllRows } from './read-all-rows';

const pictureTables = ['company', 'member', 'contact'] as const;

const foldersOurCodeFilled = new Set(['transfer', 'attachment', 'company', 'member', 'person-picture', 'sender-picture']);

const messagesNamingAnAttachment =
	"select tags::text || content from events where tags::text || content like '%/shared/attachment/%'";

type PictureRow = { table: (typeof pictureTables)[number]; id: string; path: string };

type StoredObject = { path: string; sizeBytes: number };

export type SharedFolderReport = {
	moved: PictureRow[];
	missing: PictureRow[];
	removed: Map<string, StoredObject[]>;
	left: { path: string; reason: string }[];
};

export type EmptyingOptions = { isDryRun: boolean; attachmentsNamedByMessages?: string };

export async function emptyTheSharedFolder(client: SupabaseClient, options: EmptyingOptions): Promise<SharedFolderReport> {
	const report: SharedFolderReport = { moved: [], missing: [], removed: new Map(), left: [] };
	for (const picture of await picturesInTheSharedFolder(client)) {
		const isMoved = await movedToAFile(client, picture, options.isDryRun);
		(isMoved ? report.moved : report.missing).push(picture);
	}
	const stillNamed = await pathsTheRecordNames(client);
	if (options.isDryRun) for (const { path } of report.moved) stillNamed.delete(path);
	const removable: StoredObject[] = [];
	for (const object of await sharedObjects(client)) {
		const reason = reasonToLeave(object.path, stillNamed, options.attachmentsNamedByMessages);
		if (reason) report.left.push({ path: object.path, reason });
		else removable.push(object);
	}
	if (!options.isDryRun) await removeAll(client, removable);
	report.removed = Map.groupBy(removable, ({ path }) => kindOf(path));
	return report;
}

function kindOf(path: string): string {
	return path.split('/')[2] ?? '';
}

function reasonToLeave(path: string, named: Set<string>, attachmentsNamedByMessages: string | undefined): string {
	if (named.has(path)) return 'the record names it';
	if (!foldersOurCodeFilled.has(kindOf(path))) return 'no code of ours put it there';
	if (kindOf(path) !== 'attachment') return '';
	if (attachmentsNamedByMessages === undefined) return 'nobody has said which attachments messages name';
	return attachmentsNamedByMessages.includes(path) ? 'a message names it' : '';
}

async function picturesInTheSharedFolder(client: SupabaseClient): Promise<PictureRow[]> {
	const found = await Promise.all(
		pictureTables.map(async (table) => {
			const rows = await readAllRows<{ id: string; profile_image: string }>((from, to) =>
				client.from(table).select('id, profile_image').like('profile_image', '%/shared/%').order('id').range(from, to)
			);
			return rows.map(({ id, profile_image }) => ({ table, id, path: profile_image }));
		})
	);
	return found.flat();
}

async function movedToAFile(client: SupabaseClient, picture: PictureRow, isDryRun: boolean): Promise<boolean> {
	const bucket = client.storage.from(assetBucket);
	const { data: content } = await bucket.download(picture.path);
	if (!content) return false;
	if (isDryRun) return true;
	const path = newFilePath(picture.path.split('/')[0] ?? '');
	const bytes = new Uint8Array(await content.arrayBuffer());
	accepted(await bucket.upload(path, bytes, { contentType: content.type }));
	accepted(await client.from('file').insert({ path, digest: await digestOf(bytes) }));
	accepted(await client.from(picture.table).update({ profile_image: path }).eq('id', picture.id).eq('profile_image', picture.path));
	return true;
}

async function pathsTheRecordNames(client: SupabaseClient): Promise<Set<string>> {
	const pictures = await picturesInTheSharedFolder(client);
	const documents = await Promise.all(
		(['storage_path', 'file_path'] as const).map(async (column) => {
			const rows = await readAllRows<Record<string, string>>((from, to) =>
				client.from('company_document').select(column).like(column, '%/shared/%').order('id').range(from, to)
			);
			return rows.map((row) => row[column] ?? '');
		})
	);
	return new Set([...pictures.map(({ path }) => path), ...documents.flat()]);
}

async function sharedObjects(client: SupabaseClient): Promise<StoredObject[]> {
	const companies = await readAllRows<{ id: string }>((from, to) => client.from('company').select('id').order('id').range(from, to));
	const found: StoredObject[] = [];
	for (const { id } of companies) found.push(...(await objectsUnder(client, `${id}/shared`)));
	return found;
}

async function objectsUnder(client: SupabaseClient, folder: string): Promise<StoredObject[]> {
	const entries = await readAllRows<{ name: string; id: string | null; metadata: { size?: number } | null }>((from, to) =>
		client.storage.from(assetBucket).list(folder, { offset: from, limit: to - from + 1, sortBy: { column: 'name', order: 'asc' } })
	);
	const found: StoredObject[] = [];
	for (const { name, id, metadata } of entries) {
		const path = `${folder}/${name}`;
		if (id) found.push({ path, sizeBytes: metadata?.size ?? 0 });
		else found.push(...(await objectsUnder(client, path)));
	}
	return found;
}

async function removeAll(client: SupabaseClient, objects: StoredObject[]): Promise<void> {
	for (let from = 0; from < objects.length; from += 100) {
		accepted(await client.storage.from(assetBucket).remove(objects.slice(from, from + 100).map(({ path }) => path)));
	}
}

function accepted({ error }: { error: { message: string } | null }): void {
	if (error) throw new Error(error.message);
}

function printReport(report: SharedFolderReport, isDryRun: boolean): void {
	console.log(`${isDryRun ? 'pictures to move' : 'pictures moved'}: ${report.moved.length}`);
	for (const { table, id, path } of report.moved) console.log(`  ${table} ${id} ${path}`);
	console.log(`pictures whose object is gone, left as they are: ${report.missing.length}`);
	for (const { table, id, path } of report.missing) console.log(`  ${table} ${id} ${path}`);
	for (const [kind, objects] of report.removed) {
		const bytes = objects.reduce((total, { sizeBytes }) => total + sizeBytes, 0);
		console.log(`${isDryRun ? 'to remove' : 'removed'} under shared/${kind}: ${objects.length} objects, ${bytes} bytes`);
	}
	console.log(`left: ${report.left.length}`);
	for (const { path, reason } of report.left) console.log(`  ${path} (${reason})`);
}

function optionAfter(name: string): string | undefined {
	const index = process.argv.indexOf(name);
	return index < 0 ? undefined : process.argv[index + 1];
}

async function run(): Promise<void> {
	const isDryRun = process.argv.includes('--dry-run');
	const namedPath = optionAfter('--messages-naming-attachments');
	const projectURL = process.env.SUPABASE_URL ?? '';
	const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? '';
	if (!projectURL || !serviceRoleKey) throw new Error('needs SUPABASE_URL and SUPABASE_SECRET_KEY');
	const attachmentsNamedByMessages = namedPath ? await Bun.file(namedPath).text() : undefined;
	printReport(await emptyTheSharedFolder(controlPlane({ projectURL, serviceRoleKey }), { isDryRun, attachmentsNamedByMessages }), isDryRun);
	if (attachmentsNamedByMessages !== undefined) return;
	console.log('shared/attachment is left until --messages-naming-attachments names a file holding what this answers on each host relay database:');
	console.log(`  ${messagesNamingAnAttachment}`);
}

if (import.meta.main) await run();
