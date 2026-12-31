import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { assetBucket, uploadFolder } from '$lib/file-store/address';
import type { CallingMember } from '$lib/server/member-request';
import type { CarriedFile } from './carried-files';
import { InputRefused } from './refusal';

type Uploader = Pick<CallingMember, 'companyID' | 'memberID'>;

const workspaceFolder = '/workspace/';
const namedAttachmentsSchema = z.object({ attachments: z.array(z.string()) });
const uploadedNameSchema = z.object({ filename: z.string().min(1) });

function attachmentsNamedIn(input: unknown): string[] {
	const named = namedAttachmentsSchema.safeParse(input);
	return named.success ? named.data.attachments.map((attachment) => attachment.trim()) : [];
}

function isUploadOf(uploader: Uploader, attachment: string): boolean {
	return attachment.startsWith(`${uploadFolder(uploader.companyID, uploader.memberID)}/`);
}

export function refuseAttachmentsOutOfReach(uploader: Uploader, input: unknown): void {
	const outOfReach = attachmentsNamedIn(input).filter(
		(attachment) => !attachment.startsWith(workspaceFolder) && !isUploadOf(uploader, attachment)
	);
	if (outOfReach.length === 0) return;
	throw new InputRefused(
		`${outOfReach.join(', ')}: attachments names a file in the company's workspace or one you uploaded, and a path on your own computer is neither. ` +
			'Call file_upload with the file names, PUT the bytes to each uploadURL it answers, then make this call again with the attachments it answers.',
		'attachment_out_of_reach'
	);
}

export async function uploadsNamedIn(caller: SupabaseClient, uploader: Uploader, input: unknown): Promise<CarriedFile[]> {
	return Promise.all(
		attachmentsNamedIn(input)
			.filter((attachment) => isUploadOf(uploader, attachment))
			.map((attachment) => uploadedFileAt(caller, attachment))
	);
}

async function uploadedFileAt(caller: SupabaseClient, path: string): Promise<CarriedFile> {
	const store = caller.storage.from(assetBucket);
	const held = await store.info(path);
	if (held.error) {
		throw new InputRefused(`nothing is uploaded at ${path}: PUT the file to its uploadURL first, or upload it again when a day has passed`, 'upload_gone');
	}
	const named = uploadedNameSchema.safeParse(held.data.metadata);
	return {
		path,
		filename: named.success ? named.data.filename : path,
		sizeBytes: held.data.size ?? 0,
		bytes: async () => {
			const read = await store.download(path);
			if (read.error) throw new InputRefused(`${path} could not be read: ${read.error.message}`, 'upload_gone');
			return new Uint8Array(await read.data.arrayBuffer());
		}
	};
}
