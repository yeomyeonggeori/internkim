export type NoticeMail = { to: string; subject: string; text: string; html: string };

export type SendNoticeMail = (mail: NoticeMail) => Promise<void>;

type ReadSetting = (name: string) => string | undefined;

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

type SendAnswer = { isAccepted: boolean; reasons: string[]; undelivered: string[] };

const cloudflareAPI = 'https://api.cloudflare.com/client/v4';
const senderName = 'Intern Kim';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function listAt(value: unknown, key: string): unknown[] {
	const list = isRecord(value) ? value[key] : undefined;
	return Array.isArray(list) ? list : [];
}

function sendAnswerOf(body: unknown): SendAnswer {
	const result = isRecord(body) ? body.result : undefined;
	return {
		isAccepted: isRecord(body) && body.success === true,
		reasons: listAt(body, 'errors').map((error) => (isRecord(error) ? `${error.code} ${error.message}` : String(error))),
		undelivered: [...listAt(result, 'permanent_bounces'), ...listAt(result, 'suppressed_recipients')].map(String)
	};
}

export function cloudflareNoticeMailSender(setting: ReadSetting, fetcher: Fetcher = fetch): SendNoticeMail | null {
	const accountID = setting('CLOUDFLARE_ACCOUNT_ID') ?? '';
	const token = setting('CLOUDFLARE_EMAIL_TOKEN') ?? '';
	const domain = setting('CLOUDFLARE_DOMAIN') ?? '';
	if (!accountID || !token || !domain) return null;
	const endpoint = `${cloudflareAPI}/accounts/${encodeURIComponent(accountID)}/email/sending/send`;
	return async (mail) => {
		const response = await fetcher(endpoint, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ from: { address: `noreply@${domain}`, name: senderName }, ...mail })
		});
		const answer = sendAnswerOf(await response.json().catch(() => null));
		if (!response.ok || !answer.isAccepted) {
			throw new Error(`Cloudflare Email Sending answered ${response.status} for ${mail.to}: ${answer.reasons.join(', ') || 'no reason given'}`);
		}
		if (answer.undelivered.includes(mail.to)) throw new Error(`Cloudflare Email Sending did not deliver to ${mail.to}: it bounced or is suppressed`);
	};
}
