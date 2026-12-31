import { downloadAddressOf } from '../../web/src/lib/file-store/address';
import { refusalKindOf, requesterCredentialOf } from './file-sends';
import {
	leafNameOf,
	prepareMailAttachment,
	prepareMedia,
	prepareWorkspaceFile,
	takeFileIntoWorkspace,
	type FileTransferDependencies
} from './file-transfer';
import { refusalAnswerOf, type Answered } from './held-asks';

type Asked = Record<string, unknown>;

type ToolFile = (dependencies: FileTransferDependencies, requester: string, asked: Asked) => Promise<Answered>;

const heldForAToolMilliseconds = 50_000;

export const toolFiles: Record<string, ToolFile> = {
	'/files/attachment': async (dependencies, requester, asked) => {
		const actor = await requesterCredentialOf(dependencies, requester);
		return prepareMedia(dependencies, requester, actor, { mediaURL: asked.path, contentType: asked.contentType });
	},
	'/files/download': (dependencies, requester, asked) => prepareWorkspaceFile(dependencies, requester, requester, asked),
	'/files/mail-attachment': (dependencies, requester, asked) => prepareMailAttachment(dependencies, requester, requester, asked),
	'/files/workspace': takeFileIntoWorkspace
};

export async function serveToolFile(
	dependencies: FileTransferDependencies,
	pathname: string,
	offered: unknown,
	heldMilliseconds = heldForAToolMilliseconds
): Promise<Response | null> {
	const toolFile = toolFiles[pathname];
	if (!toolFile) return null;
	const asked = recordOf(offered);
	const requester = textIn(asked, 'requester').toLowerCase();
	if (!requester) return Response.json({ error: 'a file is handed to the person who asked, and this names nobody' }, { status: 400 });
	const answer = await settledWithin(heldMilliseconds, () => toolFile(dependencies, requester, asked)).catch(refusalAnswerOf);
	const path = textIn(asked, 'path');
	if (answer.status !== 200) return Response.json({ ...recordOf(answer.body), kind: refusalKindOf(answer.status, path), file: path }, { status: answer.status });
	return Response.json({ transfer: namedForSaving(transferIn(answer), textIn(asked, 'filename') || leafNameOf(path)) });
}

async function settledWithin(milliseconds: number, ask: () => Promise<Answered>): Promise<Answered> {
	const until = Date.now() + milliseconds;
	let answer = await ask();
	while (transferIn(answer).state === 'pending' && Date.now() < until) answer = await ask();
	return answer;
}

function recordOf(offered: unknown): Record<string, unknown> {
	return typeof offered === 'object' && offered !== null ? { ...offered } : {};
}

function transferIn({ body }: Answered): Record<string, unknown> {
	return recordOf(recordOf(body).transfer);
}

function namedForSaving(transfer: Record<string, unknown>, filename: string): Record<string, unknown> {
	return typeof transfer.address === 'string' ? { ...transfer, address: downloadAddressOf(transfer.address, filename) } : transfer;
}

function textIn(asked: Asked, field: string): string {
	const value = asked[field];
	return typeof value === 'string' ? value.trim() : '';
}
