import { TransferFailed } from '../../web/src/lib/file-store/store';
import { keepInTheMessenger, openToSend, readToSend, type FileTransferDependencies } from './file-transfer';

export const filenameHeader = 'X-Internkim-Filename';

type FileToSendAsked = { requester: string; path: string };

type Sending = (dependencies: FileTransferDependencies, asked: FileToSendAsked) => Promise<Response>;

const sendings: Record<string, Sending> = {
	'/files/read': async (dependencies, { requester, path }) => {
		const read = await readToSend(dependencies, requester, path);
		return new Response(read.body, { headers: { 'Content-Type': read.contentType, [filenameHeader]: encodeURIComponent(read.filename) } });
	},
	'/files/open': async (dependencies, { requester, path }) => Response.json({ file: await openToSend(dependencies, requester, path) }),
	'/files/messenger': async (dependencies, { requester, path }) =>
		Response.json({ attachment: await keepInTheMessenger(dependencies, requester, path) })
};

function askedOf(offered: unknown): FileToSendAsked | null {
	const asked = offered as { requester?: unknown; path?: unknown } | null;
	const requester = typeof asked?.requester === 'string' ? asked.requester.trim().toLowerCase() : '';
	const path = typeof asked?.path === 'string' ? asked.path.trim() : '';
	return requester && path ? { requester, path } : null;
}

export async function serveFileSending(dependencies: FileTransferDependencies, pathname: string, offered: unknown): Promise<Response | null> {
	const sending = sendings[pathname];
	if (!sending) return null;
	const asked = askedOf(offered);
	if (!asked) return Response.json({ error: 'a file to send names who sends it and its path' }, { status: 400 });
	try {
		return await sending(dependencies, asked);
	} catch (failure) {
		if (failure instanceof TransferFailed) return Response.json({ error: failure.message }, { status: failure.status });
		throw failure;
	}
}
