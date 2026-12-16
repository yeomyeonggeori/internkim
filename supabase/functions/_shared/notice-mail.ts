export type NoticeMail = { to: string; subject: string; text: string; html: string };

export type SendNoticeMail = (mail: NoticeMail) => Promise<void>;

type ReadSetting = (name: string) => string | undefined;

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

type SendAnswer = {
	success?: boolean;
	errors?: Array<{ code?: number; message?: string }>;
	result?: { permanent_bounces?: string[]; suppressed_recipients?: string[] } | null;
};

const cloudflareAPI = 'https://api.cloudflare.com/client/v4';
const senderName = 'Intern Kim';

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
		const answer: SendAnswer = await response.json().catch(() => ({}));
		if (!response.ok || answer.success !== true) {
			const reasons = (answer.errors ?? []).map((error) => `${error.code} ${error.message}`).join(', ');
			throw new Error(`Cloudflare Email Sending answered ${response.status} for ${mail.to}: ${reasons || 'no reason given'}`);
		}
		const refused = [...(answer.result?.permanent_bounces ?? []), ...(answer.result?.suppressed_recipients ?? [])];
		if (refused.includes(mail.to)) throw new Error(`Cloudflare Email Sending did not deliver to ${mail.to}: it bounced or is suppressed`);
	};
}
