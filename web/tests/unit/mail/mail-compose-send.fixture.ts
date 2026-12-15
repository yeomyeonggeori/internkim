import { beforeEach, describe, expect, mock, test } from 'bun:test';

const companyStore = new Map<string, File>();
const mailsSent: Record<string, unknown>[] = [];
let sendsRefused = 0;

const centralPlane = { ...(await import('../../../src/lib/supabase')) };
const companyTransfer = { ...(await import('../../../src/lib/transfer/company-transfer')) };
const publicAPICall = { ...(await import('../../../src/lib/public-api-call')) };

function refusalOfAGoneUpload(input: Record<string, unknown>): Error | null {
	const places = Array.isArray(input.attachments) ? input.attachments.map(String) : [];
	const gone = places.find((place) => !companyStore.has(place));
	return gone ? new Error(`${gone}: ${gone} is no longer among the files sample@example.com uploaded; attach it again`) : null;
}

Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
mock.module('../../../src/routes/mail/mail-account-api', () => ({
	recordMailAccount: async () => ({}),
	keepRecordMailAccount: async () => ({}),
	testRecordMailAccount: async () => ({})
}));
mock.module('../../../src/lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));
mock.module('../../../src/lib/transfer/company-transfer', () => ({
	...companyTransfer,
	stagedInTheStore: async (file: File) => {
		const object = `company/person/member/upload/${crypto.randomUUID()}`;
		companyStore.set(object, file);
		return object;
	}
}));
mock.module('../../../src/lib/public-api-call', () => ({
	...publicAPICall,
	invokeTool: async (name: string, input: Record<string, unknown>) => {
		if (name !== 'mail_message_send') return {};
		const refusal = refusalOfAGoneUpload(input);
		if (refusal) throw refusal;
		if (sendsRefused > 0) {
			sendsRefused -= 1;
			throw new Error('the mail server refused');
		}
		mailsSent.push(input);
		return {};
	}
}));

const { stageWorkspaceFile } = await import('../../../src/routes/files/files-api');
const { emptyComposeDraft } = await import('../../../src/routes/mail/mail-account-draft');
const { attachmentsFor, isAnyToAttachAgain, withoutAttachment } = await import('../../../src/routes/mail/mail-compose-attachments');
const { createMailPageController } = await import('../../../src/routes/mail/mail-page-controller.svelte');
const { mailText } = await import('../../../src/routes/mail/text');

beforeEach(() => {
	companyStore.clear();
	mailsSent.length = 0;
	sendsRefused = 0;
});

async function draftCarrying(...names: string[]) {
	const files = names.map((name) => new File([`contents of ${name}`], name));
	const attachments = await Promise.all(
		attachmentsFor([], files, () => crypto.randomUUID(), () => '').map(async (attachment) => ({
			...attachment,
			state: 'done' as const,
			stagedObject: await stageWorkspaceFile(attachment.file, () => undefined)
		}))
	);
	const controller = createMailPageController(mailText.en, 'workspace-sample');
	controller.composeDraft = { ...emptyComposeDraft, to: 'sample@example.com', body: 'Attached.', attachments };
	controller.isComposeOpen = true;
	return controller;
}

async function contentsOfTheMail(mail: Record<string, unknown> | undefined): Promise<(string | undefined)[]> {
	const places = Array.isArray(mail?.attachments) ? mail.attachments.map(String) : [];
	return Promise.all(places.map((place) => companyStore.get(place)?.text()));
}

describe('a file attached to a mail being written', () => {
	test('is named to the mail by where it was uploaded, in the order it was attached', async () => {
		const controller = await draftCarrying('report.pdf', 'receipt.jpg');

		await controller.sendMessage();

		expect(await contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf', 'contents of receipt.jpg']);
		expect(controller.isComposeOpen).toBe(false);
	});

	test('is not named when it is removed before the mail is sent', async () => {
		const controller = await draftCarrying('report.pdf', 'wrong-file.pdf');
		const [, wrong] = controller.composeDraft.attachments;
		controller.composeDraft.attachments = withoutAttachment(controller.composeDraft.attachments, wrong.id);

		await controller.sendMessage();

		expect(await contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf']);
	});

	test('is sent on a retry after only the mail server refused the first send', async () => {
		const controller = await draftCarrying('report.pdf');
		sendsRefused = 1;

		await controller.sendMessage();
		expect(controller.composeMessage).toBe('the mail server refused');
		expect(controller.isComposeOpen).toBe(true);
		await controller.sendMessage();

		expect(await contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf']);
	});

	test('that is gone by the time the mail is sent stops the mail, and the screen names it to attach again', async () => {
		const controller = await draftCarrying('report.pdf', 'receipt.jpg');
		companyStore.delete(controller.composeDraft.attachments[1].stagedObject);

		await controller.sendMessage();

		expect(mailsSent).toEqual([]);
		expect(controller.composeMessage).toBe('receipt.jpg is no longer uploaded, so nothing was sent. Remove it and attach it again.');
		expect(controller.composeDraft.attachments.map((attachment) => attachment.failure)).toEqual([null, 'attachAgain']);
		expect(isAnyToAttachAgain(controller.composeDraft.attachments)).toBe(true);
	});

	test('leaves a mail opened meanwhile alone while the first is being sent', async () => {
		const controller = await draftCarrying('report.pdf');
		const sending = controller.sendMessage();
		controller.composeDraft = { ...emptyComposeDraft, to: 'other@example.com', body: 'Another mail.' };
		await sending;

		expect(mailsSent).toHaveLength(1);
		expect(mailsSent[0]).toMatchObject({ to: ['sample@example.com'], text: 'Attached.' });
		expect(controller.composeDraft.attachments).toEqual([]);
	});
});
