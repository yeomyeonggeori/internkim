import type { FileUploadInput, FileUploadResult } from '../catalog/file-upload';
import { newUploadPath } from '$lib/file-store/address';
import { uploadedNameHeader } from '$lib/file-store/store';
import { InputRefused } from '../refusal';
import { uploadPlaceAt } from '../upload-place';
import type { RecordContext } from './company';

export async function fileUpload(context: RecordContext, input: FileUploadInput): Promise<FileUploadResult> {
	const fileNames = input.fileNames.map(leafNameOf);
	return { uploads: await Promise.all(fileNames.map((fileName) => placeFor(context, fileName))) };
}

function leafNameOf(offered: string): string {
	const leaf = offered.replaceAll('\\', '/').split('/').pop()?.trim() ?? '';
	if (['', '.', '..'].includes(leaf)) throw new InputRefused(`${offered} names a folder, and file_upload takes the name of a file`);
	return leaf;
}

async function placeFor(context: RecordContext, fileName: string): Promise<FileUploadResult['uploads'][number]> {
	const { storagePath, uploadURL } = await uploadPlaceAt(context.caller, newUploadPath(context.companyID, context.requesterID));
	return { fileName, uploadURL, headers: [uploadedNameHeader(fileName)], attachment: storagePath };
}
