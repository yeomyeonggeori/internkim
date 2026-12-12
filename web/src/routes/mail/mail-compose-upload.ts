import { fetchWorkspaceRoots, uploadWorkspaceFiles, type UploadProgress } from '../files/files-api';
import { outgoingAttachmentDirectory } from './mail-compose-attachments';

let requesterHome: Promise<string> | null = null;

async function personalRootPath(): Promise<string> {
	const roots = await fetchWorkspaceRoots();
	const personal = roots.find((root) => root.kind === 'personal');
	if (!personal) throw new Error('the company computer answered no personal workspace to put the file in');
	return personal.agentPath;
}

function requesterHomePath(): Promise<string> {
	requesterHome ??= personalRootPath().catch((failure: unknown) => {
		requesterHome = null;
		throw failure;
	});
	return requesterHome;
}

export async function uploadedAttachmentPath(file: File, uploadID: string, onProgress: UploadProgress): Promise<string> {
	const directory = outgoingAttachmentDirectory(await requesterHomePath(), uploadID);
	const [uploadedName] = await uploadWorkspaceFiles(directory, [file], onProgress);
	return `${directory}/${uploadedName ?? file.name}`;
}
