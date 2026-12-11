import { onMessengerCacheReset } from '$lib/messenger/cache-scope';
import { fetchMessengerDirectory } from '$lib/messenger/messenger-directory';
import { isSupabaseConfigured } from '$lib/supabase';
import { mailMemberNamesByEmail, type MailMemberNames } from './mail-message-utils';

class MailMemberNameStore {
	byEmail = $state<MailMemberNames>(new Map());
	private loading: Promise<void> | null = null;

	constructor() {
		onMessengerCacheReset(() => {
			this.byEmail = new Map();
			this.loading = null;
		});
	}

	load(): Promise<void> {
		if (!isSupabaseConfigured()) return Promise.resolve();
		this.loading ??= fetchMessengerDirectory().then((directory) => {
			this.byEmail = mailMemberNamesByEmail(directory);
		});
		return this.loading;
	}
}

export const mailMemberNames = new MailMemberNameStore();
