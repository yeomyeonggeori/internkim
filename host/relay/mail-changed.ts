import { mailChangedEventKind } from '../../web/src/lib/mail/mail-changed-signal';
import { carriesTheHostServiceToken, hostServiceTokenPath } from './host-service-token';

export const mailChangedPath = '/mail-changed';

export type MailChanged = { memberID: string; mailbox: string };

type DeliverToMember = (event: Record<string, unknown>, memberID: string) => void;

export function readMailChanged(offered: unknown): MailChanged | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const held = offered as Record<string, unknown>;
	const memberID = text(held.memberID);
	const mailbox = text(held.mailbox);
	if (!memberID || !mailbox) return null;
	return { memberID, mailbox };
}

export function mailChangedDoor(deliver: DeliverToMember, tokenPath = hostServiceTokenPath()): (request: Request) => Promise<Response> {
	return async (request) => {
		if (!(await carriesTheHostServiceToken(request, tokenPath))) return new Response('host services only', { status: 401 });
		const changed = readMailChanged(await request.json().catch(() => null));
		if (!changed) return new Response('that does not name whose mail changed and where', { status: 400 });
		deliver({ kind: mailChangedEventKind, mailbox: changed.mailbox }, changed.memberID);
		return new Response(null, { status: 204 });
	};
}

function text(offered: unknown): string {
	return typeof offered === 'string' ? offered.trim() : '';
}
