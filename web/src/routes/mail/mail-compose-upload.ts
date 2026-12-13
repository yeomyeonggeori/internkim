import { isGoneFromTheStore } from '$lib/transfer/host-transfer';
import { fetchWorkspaceRoots, takeStagedFile, uploadWorkspaceFiles } from '../files/files-api';
import { outgoingAttachmentDirectory, type ComposeAttachment } from './mail-compose-attachments';

export type ChangeAttachment = (id: string, changes: Partial<ComposeAttachment>) => void;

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

async function takeOrUploadAgain(stagedObject: string, directory: string, file: File): Promise<void> {
	try {
		if (stagedObject) return await takeStagedFile(stagedObject, directory, file);
	} catch (failure) {
		if (!isGoneFromTheStore(failure)) throw failure;
	}
	await uploadWorkspaceFiles(directory, [file]);
}

async function takenIntoTheWorkspace({ id, file, stagedObject }: ComposeAttachment): Promise<string> {
	const directory = outgoingAttachmentDirectory(await requesterHomePath(), id);
	await takeOrUploadAgain(stagedObject, directory, file);
	return `${directory}/${file.name}`;
}

async function attachmentInTheWorkspace(attachment: ComposeAttachment, change: ChangeAttachment): Promise<ComposeAttachment> {
	if (attachment.state !== 'done' || attachment.workspacePath) return attachment;
	const workspacePath = await takenIntoTheWorkspace(attachment);
	change(attachment.id, { workspacePath });
	return { ...attachment, workspacePath };
}

export async function attachmentsInTheWorkspace(attachments: ComposeAttachment[], change: ChangeAttachment): Promise<ComposeAttachment[]> {
	const taking = attachments.map((attachment) => attachmentInTheWorkspace(attachment, change));
	await Promise.allSettled(taking);
	return Promise.all(taking);
}
