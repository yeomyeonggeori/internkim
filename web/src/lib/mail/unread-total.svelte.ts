import { mailUnreadTotal, type MailUnreadMailbox } from './unread-total';

const MAIL_POLL_INTERVAL_MS = 2 * 60 * 1000;
const MIN_FOCUS_REREAD_GAP_MS = 15 * 1000;

type OpenMail = {
	hasLoadedAccount: () => boolean;
	account: () => { isConfigured: boolean; defaultMailbox?: string };
	mailboxes: () => readonly MailUnreadMailbox[];
};

class MailUnread {
	private mailboxes = $state.raw<MailUnreadMailbox[]>([]);
	private defaultMailbox = $state('INBOX');
	readonly total = $derived(mailUnreadTotal(this.mailboxes, this.defaultMailbox));
	arrivals = $state(0);

	private stopFollowing: (() => void) | null = null;
	private followedScope = '';
	private openMailPages = 0;
	private reading: Promise<void> | null = null;
	private isRereadWanted = false;
	private isConfigured: boolean | null = null;
	private hasCounted = false;
	private lastReadAt = 0;
	private generation = 0;

	follow = (scope = ''): void => {
		if (this.stopFollowing && this.followedScope === scope) return;
		if (this.stopFollowing) this.forget();
		this.followedScope = scope;

		const initialTimer = setTimeout(() => {
			if (this.openMailPages === 0) void this.reread();
		}, 0);

		const pollTimer = setInterval(() => {
			if (this.openMailPages > 0 || this.isConfigured === false) return;
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
			void this.reread();
		}, MAIL_POLL_INTERVAL_MS);

		const onFocus = () => this.rereadIfStale();
		const onVisibility = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
				this.rereadIfStale();
			}
		};
		if (typeof window !== 'undefined') window.addEventListener('focus', onFocus);
		if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

		this.stopFollowing = () => {
			clearTimeout(initialTimer);
			clearInterval(pollTimer);
			if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus);
			if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
		};
	};

	forget = (): void => {
		this.stopFollowing?.();
		this.stopFollowing = null;
		this.followedScope = '';
		this.clear();
	};

	leaveReadingToMail = (): (() => void) => {
		this.openMailPages += 1;
		return () => {
			this.openMailPages = Math.max(0, this.openMailPages - 1);
		};
	};

	showMailState = (
		account: { isConfigured: boolean; defaultMailbox?: string },
		mailboxes: readonly MailUnreadMailbox[]
	): void => {
		this.isConfigured = account.isConfigured;
		this.defaultMailbox = account.defaultMailbox || 'INBOX';
		this.mailboxes = account.isConfigured ? [...mailboxes] : [];
		this.hasCounted = true;
		this.lastReadAt = Date.now();
	};

	private clear(): void {
		this.generation += 1;
		this.mailboxes = [];
		this.defaultMailbox = 'INBOX';
		this.arrivals = 0;
		this.isConfigured = null;
		this.hasCounted = false;
		this.lastReadAt = 0;
		this.isRereadWanted = false;
	}

	private rereadIfStale(): void {
		if (this.openMailPages > 0 || this.isConfigured === false) return;
		if (Date.now() - this.lastReadAt < MIN_FOCUS_REREAD_GAP_MS) return;
		void this.reread();
	}

	private reread = (): Promise<void> => {
		if (this.reading) {
			this.isRereadWanted = true;
			return this.reading;
		}
		this.reading = this.readUntilSettled().finally(() => {
			this.reading = null;
		});
		return this.reading;
	};

	private async readUntilSettled(): Promise<void> {
		do {
			this.isRereadWanted = false;
			await this.read();
		} while (this.isRereadWanted);
	}

	private async read(): Promise<void> {
		const generation = this.generation;
		if (this.openMailPages > 0 || !this.stopFollowing || this.isConfigured === false) return;
		try {
			if (this.isConfigured === null) {
				const account = await readMailAccount();
				if (generation !== this.generation || this.openMailPages > 0 || !this.stopFollowing) return;
				this.isConfigured = account.isConfigured;
				this.defaultMailbox = account.defaultMailbox || 'INBOX';
				if (!account.isConfigured) {
					this.mailboxes = [];
					this.hasCounted = true;
					this.lastReadAt = Date.now();
					return;
				}
			}
			const mailboxes = await readMailboxes();
			if (generation !== this.generation || this.openMailPages > 0 || !this.stopFollowing) return;
			const before = this.total;
			this.mailboxes = mailboxes;
			if (this.hasCounted && this.total > before) this.arrivals += 1;
			this.hasCounted = true;
			this.lastReadAt = Date.now();
		} catch (failure) {
			console.warn('the rail did not count the unread mail', failure);
		}
	}
}

export const mailUnread = new MailUnread();

const silentErrors = { fallback: '', serviceUnavailable: '' };

async function readMailAccount(): Promise<{ isConfigured: boolean; defaultMailbox?: string }> {
	const { fetchMailAccount } = await import('../../routes/mail/mail-api');
	const account = await fetchMailAccount(silentErrors);
	return { isConfigured: account.isConfigured === true, defaultMailbox: account.defaultMailbox };
}

async function readMailboxes(): Promise<MailUnreadMailbox[]> {
	const { fetchMailboxes } = await import('../../routes/mail/mail-api');
	return fetchMailboxes(silentErrors);
}

export function countUnreadFromOpenMail(open: OpenMail): void {
	$effect(() => mailUnread.leaveReadingToMail());

	$effect(() => {
		if (!open.hasLoadedAccount()) return;
		mailUnread.showMailState(open.account(), open.mailboxes());
	});
}
