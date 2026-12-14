import { mock } from 'bun:test';

const scenario = process.argv[2];
const isConfigured = scenario !== 'unconfigured-settings';
const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
	for (let index = 0; index < 5; index += 1) await turn();
};

Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);

function createGate() {
	let open = () => {};
	const opened = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { open, opened };
}

const accountGate = createGate();
const wholeListGate = createGate();
const unreadListGate = createGate();
const centralPlane = { ...(await import('$lib/supabase')) };
mock.module('$lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));
mock.module('../../../src/routes/mail/mail-account-api', () => ({
	recordMailAccount: async () => {
		await accountGate.opened;
		return { email: isConfigured ? 'member@example.com' : '', isConfigured, defaultMailbox: 'INBOX' };
	},
	keepRecordMailAccount: async () => ({}),
	testRecordMailAccount: async () => ({})
}));
mock.module('$lib/public-api-call', () => ({
	invokeTool: async (name: string, input: Record<string, unknown>) => {
		if (name === 'mail_mailbox_list') return { mailboxes: [] };
		if (name !== 'mail_message_list') return {};
		const isUnreadOnly = input.unreadOnly === true;
		await (isUnreadOnly ? unreadListGate : wholeListGate).opened;
		return { messages: [{ uid: 1, mailbox: 'INBOX', subject: isUnreadOnly ? 'Unread' : 'Whole', isRead: !isUnreadOnly }], nextCursor: 'later' };
	}
}));
const { createMailPageController, preloadMailScope } = await import('../../../src/routes/mail/mail-page-controller.svelte');
const { mailText } = await import('../../../src/routes/mail/text');

void preloadMailScope('workspace-sample');
const controller = createMailPageController(mailText.en, 'workspace-sample');
void controller.loadMail();

async function chooseUnreadWhileLoading() {
	accountGate.open();
	await settle();
	void controller.setUnreadOnly(true);
	wholeListGate.open();
	await settle();
	unreadListGate.open();
	await settle();
	return {
		subjects: controller.messages.map((message) => message.subject),
		isUnreadOnly: controller.isUnreadOnly,
		isShowingUnreadOnly: controller.isShowingUnreadOnly,
		isLoadingMessages: controller.isLoadingMessages
	};
}

async function typeSettingsWhileLoading() {
	controller.openSettings();
	controller.accountDraft.email = 'typed@example.com';
	controller.accountDraft.imapPassword = 'typed-secret';
	accountGate.open();
	wholeListGate.open();
	await settle();
	return { email: controller.accountDraft.email, imapPassword: controller.accountDraft.imapPassword, hasLoadedAccount: controller.hasLoadedAccount };
}

console.log(JSON.stringify(scenario === 'unread' ? await chooseUnreadWhileLoading() : await typeSettingsWhileLoading()));
