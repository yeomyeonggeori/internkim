import { beforeEach, describe, expect, mock, test } from 'bun:test';

const companyStore = new Map<string, File>();
const workspace = new Map<string, string>();
const mailsSent: Record<string, unknown>[] = [];
let takesRefused = 0;
let takesUnanswered = 0;
let uploads = 0;
let takesAtOnce = 0;
let mostTakesAtOnce = 0;
let sendsRefused = 0;

const home = '/workspace/private/people/person-1';
const centralPlane = { ...(await import('../../../src/lib/supabase')) };
const companyTransfer = { ...(await import('../../../src/lib/transfer/company-transfer')) };
const publicAPICall = { ...(await import('../../../src/lib/public-api-call')) };
const hostBridge = { ...(await import('../../../src/lib/host-bridge')) };

async function takeFromTheStore(body: Record<string, unknown>): Promise<{ file: { path: string } }> {
	const file = companyStore.get(String(body.object));
	if (!file) throw new companyTransfer.TransferFailed(404, 'nothing this member may read was uploaded there');
	takesAtOnce += 1;
	mostTakesAtOnce = Math.max(mostTakesAtOnce, takesAtOnce);
	const contents = await file.text();
	takesAtOnce -= 1;
	if (takesRefused > 0) {
		takesRefused -= 1;
		throw new companyTransfer.TransferFailed(502, 'the workspace did not take the file');
	}
	companyStore.delete(String(body.object));
	const path = `${body.directoryPath}/${body.filename}`;
	workspace.set(path, contents);
	if (takesUnanswered > 0) {
		takesUnanswered -= 1;
		throw new companyTransfer.TransferFailed(504, 'the company computer went away');
	}
	return { file: { path } };
}

Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
mock.module('../../../src/routes/mail/mail-account-api', () => ({
	recordMailAccount: async () => ({}),
	keepRecordMailAccount: async () => ({}),
	testRecordMailAccount: async () => ({})
}));
mock.module('../../../src/lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));
mock.module('../../../src/lib/host-bridge', () => ({
	...hostBridge,
	callCompanyApp: async () => ({ status: 200, body: { roots: [{ id: 'home', label: '', agentPath: home, kind: 'personal' }] } })
}));
mock.module('../../../src/lib/transfer/company-transfer', () => ({
	...companyTransfer,
	stagedInTheStore: async (file: File) => {
		const object = `staged/${crypto.randomUUID()}`;
		companyStore.set(object, file);
		uploads += 1;
		return object;
	},
	takenThroughTheHost: (_capability: string, body: Record<string, unknown>) => takeFromTheStore(body)
}));
mock.module('../../../src/lib/public-api-call', () => ({
	...publicAPICall,
	invokeTool: async (name: string, input: Record<string, unknown>) => {
		if (name !== 'mail_message_send') return {};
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
const { attachmentsFor, withoutAttachment } = await import('../../../src/routes/mail/mail-compose-attachments');
const { createMailPageController } = await import('../../../src/routes/mail/mail-page-controller.svelte');
const { mailText } = await import('../../../src/routes/mail/text');

beforeEach(() => {
	companyStore.clear();
	workspace.clear();
	mailsSent.length = 0;
	takesRefused = 0;
	takesUnanswered = 0;
	uploads = 0;
	mostTakesAtOnce = 0;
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

function contentsOfTheMail(mail: Record<string, unknown> | undefined): (string | undefined)[] {
	return Array.isArray(mail?.attachments) ? mail.attachments.map((path) => workspace.get(String(path))) : [];
}

describe('a file attached to a mail being written', () => {
	test('reaches the workspace when the mail is sent, and the mail names it there', async () => {
		const controller = await draftCarrying('report.pdf', 'receipt.jpg');
		expect(workspace.size).toBe(0);

		await controller.sendMessage();

		expect(contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf', 'contents of receipt.jpg']);
		expect(mostTakesAtOnce).toBe(2);
		expect(controller.isComposeOpen).toBe(false);
	});

	test('never reaches the workspace when it is removed before the mail is sent', async () => {
		const controller = await draftCarrying('report.pdf', 'wrong-file.pdf');
		const [, wrong] = controller.composeDraft.attachments;
		controller.composeDraft.attachments = withoutAttachment(controller.composeDraft.attachments, wrong.id);

		await controller.sendMessage();

		expect([...workspace.values()]).toEqual(['contents of report.pdf']);
		expect(contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf']);
	});

	test('is not taken again when only the mail server refused the first send', async () => {
		const controller = await draftCarrying('report.pdf');
		sendsRefused = 1;

		await controller.sendMessage();
		expect(controller.composeMessage).toBe('the mail server refused');
		expect(controller.isComposeOpen).toBe(true);
		await controller.sendMessage();

		expect(contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf']);
	});

	test('is sent on a retry after the workspace failed to take it, without being uploaded again', async () => {
		const controller = await draftCarrying('report.pdf', 'receipt.jpg');
		takesRefused = 1;

		await controller.sendMessage();
		expect(controller.composeMessage).toBe('the workspace did not take the file');
		expect(mailsSent).toEqual([]);
		await controller.sendMessage();

		expect(contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf', 'contents of receipt.jpg']);
		expect(uploads).toBe(2);
	});

	test('is uploaded again when the store let it go and the answer saying it was taken never came', async () => {
		const controller = await draftCarrying('report.pdf');
		takesUnanswered = 1;

		await controller.sendMessage();
		expect(mailsSent).toEqual([]);
		await controller.sendMessage();

		expect(contentsOfTheMail(mailsSent[0])).toEqual(['contents of report.pdf']);
		expect(uploads).toBe(2);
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
