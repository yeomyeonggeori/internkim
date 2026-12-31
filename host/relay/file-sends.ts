import { TransferFailed } from '../../web/src/lib/file-store/store';
import { keepInTheMessenger, openMessengerAttachment, openToSend, readToSend, referenceOf, type ActorCredential, type FileTransferDependencies } from './file-transfer';
import { digestInURL } from './file-copies';
import type { RangedSource } from './transfer-store';

export const filenameHeader = 'X-Internkim-Filename';

export const lentSourcesPath = '/files/lent/';

export const messengerAttachmentPath = '/files/attachment';

const refusalKindByStatus: Record<number, string | undefined> = {
	403: 'not_allowed',
	404: 'not_found',
	409: 'changed_while_read',
	413: 'too_large'
};

export function refusalKindOf(status: number, path: string): string | undefined {
	if (status === 404 && referenceOf(path) === 'upload' && !digestInURL(path)) return 'upload_gone';
	return refusalKindByStatus[status];
}

const sentAsTheRequester = 'requester';

type FileToSendAsked = { requester: string; path: string; largestBytes?: number; sentAs?: typeof sentAsTheRequester; contentType?: string };

type Sending = (dependencies: FileTransferDependencies, asked: FileToSendAsked) => Promise<Response>;

export const sendings: Record<string, Sending> = {
	'/files/read': async (dependencies, { requester, path, largestBytes }) => {
		const read = await readToSend(dependencies, requester, path, largestBytes);
		return new Response(read.body, { headers: { 'Content-Type': read.contentType, [filenameHeader]: encodeURIComponent(read.filename) } });
	},
	'/files/open': async (dependencies, { requester, path }) => Response.json({ file: await openToSend(dependencies, requester, path) }),
	'/files/messenger': async (dependencies, { requester, path, sentAs }) => {
		const actor = sentAs === sentAsTheRequester ? await requesterCredentialOf(dependencies, requester) : undefined;
		return Response.json({ attachment: await keepInTheMessenger(dependencies, requester, path, { actor, staysUploaded: true }) });
	}
};

async function requesterCredentialOf(dependencies: FileTransferDependencies, requester: string): Promise<ActorCredential> {
	const credential = await dependencies.messengerCredentialOfRequester(requester);
	if (credential) return credential;
	throw new TransferFailed(403, `${requester} is not an active member of this company with a messenger credential, so no messenger file is kept or read under their name`);
}

function askedOf(offered: unknown): FileToSendAsked | null {
	const asked = offered as { requester?: unknown; path?: unknown; largestBytes?: unknown; sentAs?: unknown; contentType?: unknown } | null;
	const requester = typeof asked?.requester === 'string' ? asked.requester.trim().toLowerCase() : '';
	const path = typeof asked?.path === 'string' ? asked.path.trim() : '';
	const largestBytes = typeof asked?.largestBytes === 'number' && asked.largestBytes > 0 ? asked.largestBytes : undefined;
	const contentType = typeof asked?.contentType === 'string' && asked.contentType ? asked.contentType : undefined;
	if (!requester || !path) return null;
	if (asked?.sentAs === undefined) return { requester, path, largestBytes, contentType };
	if (asked.sentAs !== sentAsTheRequester) return null;
	return { requester, path, largestBytes, sentAs: sentAsTheRequester };
}

export async function serveFileSending(dependencies: FileTransferDependencies, pathname: string, offered: unknown): Promise<Response | null> {
	const sending = sendings[pathname];
	if (!sending) return null;
	const asked = askedOf(offered);
	if (!asked) {
		return Response.json({ error: `a file to send names who sends it and its path, and sentAs is absent or "${sentAsTheRequester}"` }, { status: 400 });
	}
	return answeredOrRefused(asked.path, () => sending(dependencies, asked));
}

export async function serveMessengerAttachment(dependencies: FileTransferDependencies, offered: unknown): Promise<Response> {
	const asked = askedOf(offered);
	if (!asked) return Response.json({ error: 'an attachment to open names who asked and its address in the messenger' }, { status: 400 });
	return answeredOrRefused(asked.path, async () => {
		const actor = await requesterCredentialOf(dependencies, asked.requester);
		return Response.json({ file: await openMessengerAttachment(dependencies, actor, asked.path, asked.contentType) });
	});
}

async function answeredOrRefused(path: string, answer: () => Promise<Response>): Promise<Response> {
	try {
		return await answer();
	} catch (failure) {
		if (!(failure instanceof TransferFailed)) throw failure;
		return Response.json({ error: failure.message, kind: refusalKindOf(failure.status, path), file: path }, { status: failure.status });
	}
}

export function lenderAt(baseURL: string, lent: Map<string, RangedSource>): FileTransferDependencies['lendToTheMessenger'] {
	return (source) => {
		const ticket = crypto.randomUUID();
		lent.set(ticket, source);
		return { sourceURL: `${baseURL}${lentSourcesPath}${ticket}`, release: () => lent.delete(ticket) };
	};
}

export function servedLentSource(lent: Map<string, RangedSource>, pathname: string, request: Request): Promise<Response> | Response {
	const source = lent.get(pathname.slice(lentSourcesPath.length));
	if (!source) return new Response('nothing is lent under that name', { status: 404 });
	return source(request.headers.get('range') ?? 'bytes=0-');
}
