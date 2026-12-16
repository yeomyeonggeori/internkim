import { localeOf, type Locale } from './member-locale.ts';
import type { NoticeMail, SendNoticeMail } from './notice-mail.ts';

export type NoticeKind = 'ended' | 'a_month_before' | 'a_week_before';

export type KeptFileNotice = {
	company_id: string;
	company_name: string;
	company_time_zone: string;
	billing_address: string | null;
	kind: NoticeKind;
	subscription_ended_at: string;
	leaves_at: string;
	recipients: Array<{ email: string; locale: string | null }>;
};

type RecordAnswer = { data: unknown; error: { message: string } | null };

export type RecordCaller = { rpc: (name: string, input?: Record<string, unknown>) => PromiseLike<RecordAnswer> };

type NoticeWords = { subject: string; lines: string[]; billing: string };

const noticeHeadline: Record<Locale, Record<NoticeKind, (company: string, day: string) => string>> = {
	ko: {
		ended: (company, day) => `${company}의 구독이 끝나 ${day}에 메신저 첨부를 파일 저장소에서 지웁니다`,
		a_month_before: (company, day) => `30일 뒤 ${day}에 ${company}의 메신저 첨부를 파일 저장소에서 지웁니다`,
		a_week_before: (company, day) => `7일 뒤 ${day}에 ${company}의 메신저 첨부를 파일 저장소에서 지웁니다`
	},
	en: {
		ended: (company, day) => `${company}'s subscription ended: its messenger attachments leave file storage on ${day}`,
		a_month_before: (company, day) => `In 30 days, on ${day}, ${company}'s messenger attachments leave file storage`,
		a_week_before: (company, day) => `In 7 days, on ${day}, ${company}'s messenger attachments leave file storage`
	}
};

function wordsOf(notice: KeptFileNotice, locale: Locale): NoticeWords {
	const day = new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', {
		dateStyle: 'long',
		timeZone: notice.company_time_zone
	}).format(new Date(notice.leaves_at));
	const subject = noticeHeadline[locale][notice.kind](notice.company_name, day);
	if (locale === 'ko') {
		return {
			subject,
			lines: [
				`구독하는 동안 김인턴은 메신저 첨부를 파일 저장소에 보관했습니다. 구독이 끝나 ${day}에 그 보관본을 지웁니다.`,
				'첨부의 원본은 회사 컴퓨터에 그대로 남고, 지우기 전에 회사 컴퓨터가 같은 파일을 가지고 있는지 확인합니다. 자료실 문서와 프로필 사진은 지우지 않습니다.',
				'그날 전에 다시 구독하면 아무것도 지우지 않습니다. 설정 › 결제에서 구독할 수 있습니다.'
			],
			billing: '결제 설정 열기'
		};
	}
	return {
		subject,
		lines: [
			`While subscribed, Intern Kim kept your messenger attachments in file storage. The subscription has ended, so that stored copy is deleted on ${day}.`,
			'The originals stay on your company computer, and before deleting anything we confirm the computer holds the same file. Data room documents and profile pictures are not deleted.',
			'Subscribe again before that day and nothing is deleted. You can subscribe in Settings › Billing.'
		],
		billing: 'Open billing settings'
	};
}

function escaped(text: string): string {
	return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function htmlOf(words: NoticeWords, billingAddress: string | null): string {
	const paragraphs = words.lines.map((line) => `<p style="margin:0 0 16px">${escaped(line)}</p>`).join('');
	const link = billingAddress
		? `<p style="margin:24px 0 0"><a href="${escaped(billingAddress)}" style="color:#111;font-weight:600">${escaped(words.billing)}</a></p>`
		: '';
	return `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f6f6f6;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif;color:#111;line-height:1.6"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:32px"><h1 style="font-size:18px;margin:0 0 20px">${escaped(words.subject)}</h1>${paragraphs}${link}</div></body></html>`;
}

export function noticeMailOf(notice: KeptFileNotice, recipient: { email: string; locale: string | null }): NoticeMail {
	const words = wordsOf(notice, localeOf(recipient.locale));
	const text = [...words.lines, ...(notice.billing_address ? [notice.billing_address] : [])].join('\n\n');
	return { to: recipient.email, subject: words.subject, text, html: htmlOf(words, notice.billing_address) };
}

async function sentToEveryAdministrator(notice: KeptFileNotice, sendMail: SendNoticeMail): Promise<string[]> {
	const mails = notice.recipients.map((recipient) => noticeMailOf(notice, recipient));
	for (const mail of mails) await sendMail(mail);
	return mails.map((mail) => mail.to);
}

async function recordFailure(client: RecordCaller, notice: KeptFileNotice, reason: string): Promise<void> {
	const failed = await client.rpc('file_notice_failed', { company: notice.company_id, notice_kind: notice.kind, reason });
	if (failed.error) throw new Error(`the failed ${notice.kind} notice of company ${notice.company_id} could not be recorded: ${failed.error.message}`);
}

async function sendOne(client: RecordCaller, notice: KeptFileNotice, sendMail: SendNoticeMail | null): Promise<boolean> {
	if (!sendMail) {
		await recordFailure(client, notice, 'this deployment names no CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_EMAIL_TOKEN or CLOUDFLARE_DOMAIN');
		return false;
	}
	let sentTo: string[];
	try {
		sentTo = await sentToEveryAdministrator(notice, sendMail);
	} catch (failure) {
		await recordFailure(client, notice, failure instanceof Error ? failure.message : String(failure));
		return false;
	}
	const recorded = await client.rpc('file_notice_sent', {
		company: notice.company_id,
		ended_at: notice.subscription_ended_at,
		notice_kind: notice.kind,
		notice_leaves_at: notice.leaves_at,
		sent_to: sentTo
	});
	if (recorded.error) throw new Error(`the ${notice.kind} notice of company ${notice.company_id} went out but was not recorded: ${recorded.error.message}`);
	return true;
}

export async function sendKeptFileNotices(client: RecordCaller, sendMail: SendNoticeMail | null): Promise<number> {
	const owed = await client.rpc('file_notices_to_send');
	if (owed.error) throw new Error(`the notices owed could not be listed: ${owed.error.message}`);
	let sent = 0;
	const notices = (owed.data ?? []) as KeptFileNotice[];
	for (const notice of notices) {
		if (await sendOne(client, notice, sendMail)) sent += 1;
	}
	return sent;
}
