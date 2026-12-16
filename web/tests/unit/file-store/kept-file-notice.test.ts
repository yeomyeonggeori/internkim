import { describe, expect, test } from 'bun:test';
import { noticeMailOf, sendKeptFileNotices, type KeptFileNotice, type RecordCaller } from '../../../../supabase/functions/_shared/kept-file-notice.ts';
import { cloudflareNoticeMailSender, type NoticeMail } from '../../../../supabase/functions/_shared/notice-mail.ts';
import { tellTheOperator } from '../../../../supabase/functions/_shared/release-hold-alert.ts';

const notice: KeptFileNotice = {
	company_id: '49000000-0000-0000-0000-0000000000a0',
	company_name: '샘플 상사',
	company_time_zone: 'Asia/Seoul',
	billing_address: 'https://app.example.test/sample/settings/billing',
	kind: 'a_week_before',
	subscription_ended_at: '2026-09-01T00:00:00Z',
	leaves_at: '2026-11-30T16:00:00Z',
	recipients: [
		{ email: 'sample-lee@example.com', locale: 'ko' },
		{ email: 'example-park@example.com', locale: 'en-US' }
	]
};

type Called = { name: string; input: Record<string, unknown> };

function recordingClient(owed: KeptFileNotice[]) {
	const called: Called[] = [];
	const client: RecordCaller = {
		rpc: async (name, input = {}) => {
			called.push({ name, input });
			return name === 'file_notices_to_send' ? { data: owed, error: null } : { data: null, error: null };
		}
	};
	return { client, called };
}

describe('the notice that kept attachments leave', () => {
	test('names the day in the company time zone, what leaves, what stays and how to keep it, in the reader language', () => {
		const korean = noticeMailOf(notice, notice.recipients[0]);
		expect(korean.subject).toBe('7일 뒤 2026년 12월 1일에 샘플 상사의 메신저 첨부를 파일 저장소에서 지웁니다');
		expect(korean.text).toContain('회사 컴퓨터에 그대로 남고');
		expect(korean.text).toContain('자료실 문서와 프로필 사진은 지우지 않습니다');
		expect(korean.html).toContain('href="https://app.example.test/sample/settings/billing"');
		const english = noticeMailOf(notice, notice.recipients[1]);
		expect(english.subject).toBe("In 7 days, on December 1, 2026, 샘플 상사's messenger attachments leave file storage");
		expect(english.text).toContain('Subscribe again before that day and nothing is deleted');
	});

	test('escapes what the company named itself in the HTML', () => {
		const mail = noticeMailOf({ ...notice, company_name: '<b>Sample</b>' }, notice.recipients[1]);
		expect(mail.html).not.toContain('<b>Sample</b>');
		expect(mail.html).toContain('&lt;b&gt;Sample&lt;/b&gt;');
	});

	test('is recorded for each administrator as their mail goes out', async () => {
		const sent: NoticeMail[] = [];
		const { client, called } = recordingClient([notice]);
		expect(await sendKeptFileNotices(client, async (mail) => void sent.push(mail))).toBe(2);
		expect(sent.map((mail) => mail.to)).toEqual(['sample-lee@example.com', 'example-park@example.com']);
		expect(called.filter((call) => call.name === 'file_notice_sent').map((call) => call.input.recipient)).toEqual([
			'sample-lee@example.com',
			'example-park@example.com'
		]);
	});

	test('a mail that fails holds the notice back, and the administrators it reached are recorded so a retry skips them', async () => {
		const { client, called } = recordingClient([notice]);
		const failing = async (mail: NoticeMail) => {
			if (mail.to === 'sample-lee@example.com') throw new Error('the mail API answered 500');
		};
		expect(await sendKeptFileNotices(client, failing)).toBe(1);
		expect(called.map((call) => [call.name, call.input.recipient ?? call.input.reason])).toEqual([
			['file_notices_to_send', undefined],
			['file_notice_failed', 'the mail API answered 500'],
			['file_notice_sent', 'example-park@example.com']
		]);
	});

	test('a deployment that cannot send mail holds every notice back', async () => {
		const { client, called } = recordingClient([notice]);
		expect(await sendKeptFileNotices(client, null)).toBe(0);
		expect(called[1].name).toBe('file_notice_failed');
	});
});

describe('telling the operator about a hold', () => {
	const hold = { company_id: notice.company_id, company_name: '샘플 상사', reason: 'a_notice_was_not_sent', detail: 'the ended notice was not sent: 500', first_held_at: '2026-12-16T00:00:00Z' };

	function holdingClient() {
		const called: Called[] = [];
		const client: RecordCaller = {
			rpc: async (name, input = {}) => {
				called.push({ name, input });
				return name === 'file_release_holds_to_tell' ? { data: [hold], error: null } : { data: null, error: null };
			}
		};
		return { client, called };
	}

	test('mails the operator address once per hold and records that it did', async () => {
		const sent: NoticeMail[] = [];
		const { client, called } = holdingClient();
		expect(await tellTheOperator(client, async (mail) => void sent.push(mail), 'operator@example.com')).toEqual([]);
		expect(sent.map((mail) => mail.to)).toEqual(['operator@example.com']);
		expect(sent[0].text).toContain('a_notice_was_not_sent');
		expect(called.at(-1)).toEqual({ name: 'file_release_hold_told', input: { company: hold.company_id, told_reason: hold.reason } });
	});

	test('records nothing when no operator address is set, and says so', async () => {
		const { client, called } = holdingClient();
		const untold = await tellTheOperator(client, async () => undefined, '');
		expect(untold[0]).toContain('FILE_RELEASE_OPERATOR_EMAIL');
		expect(called.map((call) => call.name)).toEqual(['file_release_holds_to_tell']);
	});
});

describe('the Cloudflare Email Sending sender', () => {
	const settings: Record<string, string> = { CLOUDFLARE_ACCOUNT_ID: 'account-1', CLOUDFLARE_EMAIL_TOKEN: 'token-1', CLOUDFLARE_DOMAIN: 'example.test' };
	const mail: NoticeMail = { to: 'sample-lee@example.com', subject: 'subject', text: 'text', html: '<p>html</p>' };

	function answering(status: number, body: unknown) {
		const asked: Array<{ url: string; init: RequestInit }> = [];
		const fetcher = async (url: string, init: RequestInit) => {
			asked.push({ url, init });
			return Response.json(body, { status });
		};
		return { fetcher, asked };
	}

	test('is missing while any setting is', () => {
		expect(cloudflareNoticeMailSender((name) => (name === 'CLOUDFLARE_DOMAIN' ? undefined : settings[name]))).toBeNull();
	});

	test('posts to the account send endpoint from the noreply address of the domain', async () => {
		const { fetcher, asked } = answering(200, { success: true, errors: [], result: { delivered: [mail.to], permanent_bounces: [], queued: [], suppressed_recipients: [] } });
		await cloudflareNoticeMailSender((name) => settings[name], fetcher)?.(mail);
		expect(asked[0].url).toBe('https://api.cloudflare.com/client/v4/accounts/account-1/email/sending/send');
		expect(new Headers(asked[0].init.headers).get('authorization')).toBe('Bearer token-1');
		expect(JSON.parse(String(asked[0].init.body))).toEqual({ from: { address: 'noreply@example.test', name: 'Intern Kim' }, ...mail });
	});

	test('fails on a refusal and on a bounce', async () => {
		const refused = answering(400, { success: false, errors: [{ code: 10205, message: 'email.sending.error.email.recipient_suppressed' }], result: null });
		await expect(cloudflareNoticeMailSender((name) => settings[name], refused.fetcher)?.(mail)).rejects.toThrow('10205');
		const bounced = answering(200, { success: true, errors: [], result: { delivered: [], permanent_bounces: [mail.to], queued: [], suppressed_recipients: [] } });
		await expect(cloudflareNoticeMailSender((name) => settings[name], bounced.fetcher)?.(mail)).rejects.toThrow('bounced');
	});
});
