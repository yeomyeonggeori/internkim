import type { MessengerDirectory } from '$lib/messenger/messenger-directory';
import { unopenedImageAddress } from './mail-message-attachments';
import type { MailMessage } from './mail-types';

export const MAIL_MESSAGE_IFRAME_SANDBOX = 'allow-same-origin allow-popups allow-popups-to-escape-sandbox';

export function mailSenderName(from: string) {
	const [, displayName] = from.match(/^\s*(.*?)\s*<[^<>]+>\s*$/) ?? [];
	if (displayName === undefined) return from.trim();
	return displayName.replace(/^"(.*)"$/, '$1').trim() || from.trim();
}

export function mailSenderAddress(from: string) {
	const [, address] = from.match(/<([^<>]+)>\s*$/) ?? [];
	return address?.trim() ?? '';
}

export type MailMemberNames = ReadonlyMap<string, string>;

export function mailMemberNamesByEmail(directory: MessengerDirectory): MailMemberNames {
	return new Map(
		[...directory.memberOfEmail].flatMap(([email, memberID]) => {
			const name = directory.nameOfMember.get(memberID);
			return name ? [[email, name] as const] : [];
		})
	);
}

export function mailAddressOf(person: string) {
	return (mailSenderAddress(person) || person).trim();
}

export function mailPersonName(person: string, memberNames: MailMemberNames) {
	return memberNames.get(mailAddressOf(person).toLowerCase()) || mailSenderName(person);
}

export function mailAddressList(recipients: string) {
	return recipients.match(/(?:"[^"]*"|<[^>]*>|[^,])+/g)?.map((recipient) => recipient.trim()).filter(Boolean) ?? [];
}

export function mailMessageKey(message: MailMessage) {
	return `${message.mailbox}:${message.uid}`;
}

export function mailMessageTimeLabel(date: string, yesterdayLabel: string, now = new Date(), locale?: string) {
	const receivedAt = new Date(date);
	if (!date || Number.isNaN(receivedAt.getTime())) return '';
	const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	if (receivedAt >= startOfToday) return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(receivedAt);
	const startOfYesterday = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), startOfToday.getDate() - 1);
	if (receivedAt >= startOfYesterday) return yesterdayLabel;
	const isSameYear = receivedAt.getFullYear() === now.getFullYear();
	return new Intl.DateTimeFormat(locale, isSameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }).format(receivedAt);
}

export function mailMessageFullDateLabel(date: string, now = new Date(), locale?: string) {
	const receivedAt = new Date(date);
	if (!date || Number.isNaN(receivedAt.getTime())) return '';
	const isSameYear = receivedAt.getFullYear() === now.getFullYear();
	return new Intl.DateTimeFormat(locale, {
		...(isSameYear ? {} : { year: 'numeric' }),
		month: 'long',
		day: 'numeric',
		weekday: 'short',
		hour: 'numeric',
		minute: '2-digit'
	}).format(receivedAt);
}

export type MailDateGroupText = {
	today: string;
	yesterday: string;
	lastSevenDays: string;
	undated: string;
};

export type MailMessageDateGroup = {
	key: string;
	label: string;
	messages: MailMessage[];
};

export function groupMailMessagesByDate(messages: MailMessage[], groupText: MailDateGroupText, now = new Date(), locale?: string): MailMessageDateGroup[] {
	const groups = new Map<string, MailMessageDateGroup>();
	for (const message of messages) {
		const key = mailDateGroupKey(message.date, now);
		const group = groups.get(key) ?? { key, label: mailDateGroupLabel(key, groupText, now, locale), messages: [] };
		group.messages.push(message);
		groups.set(key, group);
	}
	return [...groups.values()];
}

function mailDateGroupKey(date: string, now: Date) {
	const receivedAt = new Date(date);
	if (!date || Number.isNaN(receivedAt.getTime())) return 'undated';
	const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	if (receivedAt >= startOfToday) return 'today';
	if (receivedAt >= daysBefore(startOfToday, 1)) return 'yesterday';
	if (receivedAt >= daysBefore(startOfToday, 7)) return 'lastSevenDays';
	return `month:${receivedAt.getFullYear()}-${receivedAt.getMonth() + 1}`;
}

function daysBefore(day: Date, count: number) {
	return new Date(day.getFullYear(), day.getMonth(), day.getDate() - count);
}

function mailDateGroupLabel(key: string, groupText: MailDateGroupText, now: Date, locale?: string) {
	if (key === 'today' || key === 'yesterday' || key === 'lastSevenDays' || key === 'undated') return groupText[key];
	const [year, month] = key.slice('month:'.length).split('-').map(Number);
	const isSameYear = year === now.getFullYear();
	return new Intl.DateTimeFormat(locale, isSameYear ? { month: 'long' } : { year: 'numeric', month: 'long' }).format(new Date(year, month - 1, 1));
}

export function mailHTMLDocument(messageHTML: string) {
	const message = mailHTMLParts(messageHTML);
	return `<!doctype html>
<html>
<head>
	<meta charset="utf-8">
	<meta name="referrer" content="no-referrer">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data: cid: blob:; font-src https: http: data:; style-src 'unsafe-inline' https: http: data:; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
	<style>
		html { overflow-y: hidden; overflow-x: auto; background: #ffffff; }
		body { margin: 0; padding: 16px 20px; color: #111827; font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; overflow-wrap: break-word; }
		img { max-width: 100%; }
		img[src^="cid:" i] { visibility: hidden; }
		img[src="${unopenedImageAddress}"][alt=""] { display: inline-block; min-width: 16px; min-height: 16px; border: 1px solid #c0c0c0; }
	</style>
${message.head}
</head>
<body${message.bodyAttributes}>${mailHTMLWithSafeLinkTargets(message.body)}</body>
</html>`;
}

function mailHTMLParts(messageHTML: string) {
	const head = messageHTML.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
	const body = messageHTML.match(/<body\b([^>]*)>([\s\S]*?)(?:<\/body>|$)/i);
	if (body) return { head, bodyAttributes: body[1], body: body[2] };
	return { head, bodyAttributes: '', body: messageHTML.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i, '') };
}

function mailHTMLWithSafeLinkTargets(bodyHTML: string) {
	return bodyHTML.replace(/<a\b([^>]*)>/gi, (_anchor, attributes: string) => {
		const nextAttributes = mailHTMLAnchorAttributesWithSafeRel(mailHTMLAnchorAttributesWithBlankTarget(attributes));
		return `<a${nextAttributes}>`;
	});
}

function mailHTMLAnchorAttributesWithBlankTarget(attributes: string) {
	if (mailHTMLAnchorHasAttribute(attributes, 'target')) {
		return attributes.replace(/\starget\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, ' target="_blank"');
	}
	return ` target="_blank"${attributes}`;
}

function mailHTMLAnchorAttributesWithSafeRel(attributes: string) {
	if (!mailHTMLAnchorHasAttribute(attributes, 'rel')) return ` rel="noopener noreferrer"${attributes}`;
	return attributes.replace(/\srel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i, (_match, doubleQuotedValue: string | undefined, singleQuotedValue: string | undefined, unquotedValue: string | undefined) => {
		const relValue = doubleQuotedValue ?? singleQuotedValue ?? unquotedValue ?? '';
		const relTokens = new Set(relValue.split(/\s+/).filter(Boolean));
		relTokens.add('noopener');
		relTokens.add('noreferrer');
		return ` rel="${[...relTokens].join(' ')}"`;
	});
}

function mailHTMLAnchorHasAttribute(attributes: string, name: string) {
	return new RegExp(`\\s${name}\\s*=`, 'i').test(` ${attributes}`);
}
