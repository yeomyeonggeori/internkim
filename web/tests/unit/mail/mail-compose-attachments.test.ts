import { describe, expect, test } from 'bun:test';

import { largestMailAttachmentsBytes } from '../../../src/lib/mail/mail-size-limit';
import { composeDraftPayload, emptyComposeDraft } from '../../../src/routes/mail/mail-account-draft';
import {
	attachmentDescription,
	attachmentsFor,
	carriedBytes,
	changedAttachment,
	isAnyUploading,
	isShownInline,
	outgoingAttachmentDirectory,
	withoutAttachment,
	type ComposeAttachment
} from '../../../src/routes/mail/mail-compose-attachments';

const megabyte = 1024 * 1024;
const labels = {
	uploading: '올리는 중',
	overLimit: '25 MB 초과 · 보낼 수 없음',
	uploadFailed: '올리지 못했어요',
	formatSize: (bytes: number) => `${bytes} B`
};

function identities() {
	let serial = 0;
	return () => `attachment-${++serial}`;
}

function fileOf(name: string, type: string, bytes: number): File {
	return new File([new Uint8Array(bytes)], name, { type });
}

function attached(current: ComposeAttachment[], files: File[]): ComposeAttachment[] {
	return attachmentsFor(current, files, identities(), (file) => `blob:${file.name}`);
}

const report = fileOf('report.pdf', 'application/pdf', 10 * megabyte);
const receipt = fileOf('receipt.jpg', 'image/jpeg', 3 * megabyte);
const recording = fileOf('meeting.mp4', 'video/mp4', 20 * megabyte);

describe('attaching files to a mail', () => {
	test('uploads each file that fits within what one mail may carry', () => {
		const added = attached([], [report, receipt]);

		expect(added.map((attachment) => attachment.state)).toEqual(['uploading', 'uploading']);
		expect(carriedBytes(added)).toBe(13 * megabyte);
	});

	test('keeps a file that would pass the limit as an error that is neither uploaded nor counted', () => {
		const added = attached([], [report, recording, receipt]);

		expect(added.map((attachment) => [attachment.file.name, attachment.state, attachment.failure])).toEqual([
			['report.pdf', 'uploading', null],
			['meeting.mp4', 'error', 'overLimit'],
			['receipt.jpg', 'uploading', null]
		]);
		expect(carriedBytes(added)).toBe(13 * megabyte);
		expect(attachmentDescription(added[1], labels)).toBe('25 MB 초과 · 보낼 수 없음');
	});

	test('counts what the draft already carries against the limit', () => {
		const current = attached([], [fileOf('report.pdf', 'application/pdf', largestMailAttachmentsBytes - megabyte)]);

		expect(attached(current, [fileOf('receipt.jpg', 'image/jpeg', megabyte)])[0].state).toBe('uploading');
		expect(attached(current, [fileOf('receipt.jpg', 'image/jpeg', megabyte + 1)])[0].state).toBe('error');
	});

	test('shows a fitting image inline and an image past the limit as an error chip', () => {
		const [shown, refused] = attached([], [receipt, fileOf('large.jpg', 'image/jpeg', largestMailAttachmentsBytes)]);

		expect(isShownInline(shown)).toBe(true);
		expect(isShownInline(refused)).toBe(false);
		expect(refused.previewAddress).toBe('');
	});
});

describe('sending a mail with attachments', () => {
	test('cannot be sent while any file is still uploading', () => {
		const added = attached([], [report, receipt]);
		const oneUploaded = changedAttachment(added, added[0].id, { state: 'done', stagedObject: 'staged/report' });

		expect(isAnyUploading(added)).toBe(true);
		expect(isAnyUploading(oneUploaded)).toBe(true);
		expect(isAnyUploading(changedAttachment(oneUploaded, added[1].id, { state: 'done' }))).toBe(false);
	});

	test('carries the path of each file taken into the workspace and leaves out the refused and the removed', () => {
		const [first, refused, second] = attached([], [report, recording, receipt]);
		const uploaded = [
			{ ...first, state: 'done' as const, workspacePath: '/workspace/private/people/person-1/mail-attachments/a/report.pdf' },
			refused,
			{ ...second, state: 'done' as const, workspacePath: '/workspace/private/people/person-1/mail-attachments/b/receipt.jpg' }
		];

		const payload = composeDraftPayload({ ...emptyComposeDraft, to: 'sample@example.com', subject: 'Report', body: 'Attached.', attachments: uploaded });
		const withoutReceipt = composeDraftPayload({ ...emptyComposeDraft, to: 'sample@example.com', attachments: withoutAttachment(uploaded, second.id) });

		expect(payload.attachments).toEqual([
			'/workspace/private/people/person-1/mail-attachments/a/report.pdf',
			'/workspace/private/people/person-1/mail-attachments/b/receipt.jpg'
		]);
		expect(withoutReceipt.attachments).toEqual(['/workspace/private/people/person-1/mail-attachments/a/report.pdf']);
	});

	test('names no attachments when the draft carries none', () => {
		expect('attachments' in composeDraftPayload({ ...emptyComposeDraft, to: 'sample@example.com' })).toBe(false);
	});

	test('puts each upload in a folder of its own under the requester home', () => {
		expect(outgoingAttachmentDirectory('/workspace/private/people/person-1/', 'upload-1')).toBe(
			'/workspace/private/people/person-1/mail-attachments/upload-1'
		);
	});

	test('describes an upload by how much of it has been sent', () => {
		const [uploading] = attached([], [report]);

		expect(attachmentDescription({ ...uploading, sentBytes: 4.2 * megabyte }, labels)).toBe('올리는 중 · 42%');
		expect(attachmentDescription({ ...uploading, state: 'done' }, labels)).toBe(`${10 * megabyte} B`);
		expect(attachmentDescription({ ...uploading, state: 'error', failure: 'uploadFailed' }, labels)).toBe('올리지 못했어요');
	});
});
