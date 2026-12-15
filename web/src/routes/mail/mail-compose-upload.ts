import { isGoneFromTheStore } from '$lib/transfer/host-transfer';
import { fetchWorkspaceRoots, stageWorkspaceFile, takeStagedFile } from '../files/files-api';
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

async function takenFromTheStore(stagedObject: string, file: File): Promise<string> {
	return takeStagedFile(stagedObject, outgoingAttachmentDirectory(await requesterHomePath(), stagedObject), file);
}

async function takenIntoTheWorkspace({ file, stagedObject }: ComposeAttachment): Promise<string> {
	return takenFromTheStore(stagedObject, file).catch(async (failure: unknown) => {
		if (!isGoneFromTheStore(failure)) throw failure;
		return takenFromTheStore(await stageWorkspaceFile(file), file);
	});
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
