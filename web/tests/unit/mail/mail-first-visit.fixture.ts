import { mock } from 'bun:test';

const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
const started: string[] = [];
const readUIDs: string[] = [];
let releaseAccount = () => {};
const account = new Promise<{ email: string; isConfigured: boolean; defaultMailbox: string }>((resolve) => {
	releaseAccount = () => resolve({ email: 'member@example.com', isConfigured: true, defaultMailbox: 'INBOX' });
});
const centralPlane = { ...(await import('$lib/supabase')) };
mock.module('$lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));
mock.module('../../../src/routes/mail/mail-account-api', () => ({
	recordMailAccount: () => account,
	keepRecordMailAccount: async () => ({}),
	testRecordMailAccount: async () => ({})
}));
mock.module('$lib/public-api-call', () => ({
	invokeTool: (name: string, input: Record<string, unknown>) => {
		started.push(name);
		if (name === 'mail_mailbox_list') return new Promise(() => {});
		if (name === 'mail_message_list') {
			return Promise.resolve({
				messages: [1, 2].map((uid) => ({ uid, mailbox: 'INBOX', subject: `Message ${uid}`, isRead: true })),
				nextCursor: ''
			});
		}
		if (name === 'mail_message_read') {
			readUIDs.push(String(input.uid));
			return Promise.resolve({ uid: Number(input.uid), mailbox: 'INBOX', body: `Body ${input.uid}` });
		}
		return Promise.resolve({});
	}
}));
const { createMailPageController, preloadMailScope } = await import('../../../src/routes/mail/mail-page-controller.svelte');
const { mailText } = await import('../../../src/routes/mail/text');

void preloadMailScope('workspace-sample');
const controller = createMailPageController(mailText.en, 'workspace-sample');
void controller.loadMail();
await turn();
const startedBeforeAccount = [...started];
releaseAccount();
for (let index = 0; index < 5; index += 1) await turn();
console.log(
	JSON.stringify({
		startedBeforeAccount,
		visible: controller.messages.map((message) => message.subject),
		isLoading: controller.isLoading,
		isLoadingMessages: controller.isLoadingMessages,
		messageLists: started.filter((name) => name === 'mail_message_list').length,
		reads: readUIDs.sort(),
		selectedBody: controller.selectedMessage?.body
	})
);
