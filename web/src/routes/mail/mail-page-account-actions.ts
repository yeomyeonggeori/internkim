import { userFacingFailure } from '$lib/user-facing-failure';
import { fetchMailAccount, fetchMailBootstrap, saveMailAccount, testMailAccount } from './mail-api';
import { createMailAccountDraft, emptyMailAccount, isPasswordNeededAgain, isSameMailAccount, mailAccountDraftPayload } from './mail-account-draft';
import { mailMessageListQuery } from './mail-message-page-cache';
import { requestedMessageListFilter } from './mail-page-message-list-actions';
import { showVisibleMessage } from './mail-page-message-detail-actions';
import type { MailPageControllerState, MailPageText } from './mail-page-controller-types';
import type { MailAccount } from './mail-types';

type MailAccountHolder = Pick<MailPageControllerState, 'account' | 'accountDraft' | 'isSettingsOpen'>;

export function showMailAccount(controller: MailAccountHolder, account: MailAccount) {
	const isDraftBeingTyped = controller.isSettingsOpen && isSameMailAccount(controller.account, account);
	controller.account = account;
	if (!isDraftBeingTyped) controller.accountDraft = createMailAccountDraft(account);
}

export async function loadMailBootstrap(controller: MailPageControllerState, text: MailPageText) {
	const filter = requestedMessageListFilter(controller);
	const query = mailMessageListQuery(controller.selectedMailbox || 'INBOX', filter);
	const bootstrap = await fetchMailBootstrap(query, controller.mailErrors(text.errors.connectAccount));
	showMailAccount(controller, { ...emptyMailAccount, ...bootstrap.account });
	controller.selectedMailbox = controller.selectedMailbox || controller.account.defaultMailbox || 'INBOX';
	if (bootstrap.hasCachedMailboxes) controller.mailboxes = bootstrap.mailboxes;
	if (bootstrap.hasCachedMessages) {
		controller.activeSearchText = filter.searchText;
		controller.isShowingUnreadOnly = filter.isUnreadOnly;
		controller.messagePageIndex = 0;
		controller.messages = bootstrap.messages;
		controller.nextCursor = bootstrap.nextCursor;
		controller.hasMoreMessages = bootstrap.nextCursor !== '';
		showVisibleMessage(controller, text, controller.canSelectFirstMessage && !controller.requestedMessage);
	}
	if (!controller.account.isConfigured) {
		controller.mailboxes = [];
		controller.resetMessageList();
	}
}

export async function loadMailAccount(controller: MailPageControllerState, text: MailPageText) {
	showMailAccount(controller, { ...emptyMailAccount, ...(await fetchMailAccount(controller.mailErrors(text.errors.connectAccount))) });
	controller.selectedMailbox = controller.selectedMailbox || controller.account.defaultMailbox || 'INBOX';
}

export function openMailSettings(controller: MailPageControllerState) {
	controller.accountDraft = createMailAccountDraft(controller.account);
	controller.settingsMessage = '';
	controller.isSettingsOpen = true;
}

export async function saveMailAccountDraft(controller: MailPageControllerState, text: MailPageText) {
	if (isPasswordNeededAgain(controller.account, controller.accountDraft)) {
		controller.settingsMessage = text.settingsSheet.passwordNeededAgain;
		return;
	}
	controller.isSavingAccount = true;
	controller.settingsMessage = '';
	try {
		const payload = mailAccountDraftPayload(controller.accountDraft);
		controller.account = { ...emptyMailAccount, ...(await saveMailAccount(payload, controller.mailErrors(text.errors.saveAccount))) };
		controller.accountDraft = createMailAccountDraft(controller.account);
		controller.settingsMessage = text.settingsSheet.saved;
		controller.mailboxes = [];
		controller.selectedMailbox = controller.account.defaultMailbox || 'INBOX';
		controller.resetMessageList();
		await controller.loadMail();
		controller.isSettingsOpen = false;
	} catch (error) {
		controller.settingsMessage = userFacingFailure('Saving the mail account failed', error, { failed: text.settingsSheet.saveFailed });
	} finally {
		controller.isSavingAccount = false;
	}
}

export async function testMailAccountDraft(controller: MailPageControllerState, text: MailPageText) {
	controller.isTestingAccount = true;
	controller.settingsMessage = '';
	try {
		await testMailAccount(mailAccountDraftPayload(controller.accountDraft), controller.mailErrors(text.settingsSheet.testFailed));
		controller.settingsMessage = text.settingsSheet.testSucceeded;
	} catch (error) {
		controller.settingsMessage = userFacingFailure('Testing the mail account failed', error, { failed: text.settingsSheet.testFailed });
	} finally {
		controller.isTestingAccount = false;
	}
}
