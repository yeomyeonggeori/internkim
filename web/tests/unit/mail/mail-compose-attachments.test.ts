import { describe, expect, test } from 'bun:test';

import { largestMailAttachmentsBytes } from '../../../src/lib/mail/mail-size-limit';
import { composeDraftPayload, emptyComposeDraft } from '../../../src/routes/mail/mail-account-draft';
import {
	attachmentDescription,
	attachmentsFor,
	carriedBytes,
	changedAttachment,
	isAnyToAttachAgain,
	isAnyUploading,
	isShownInline,
	markedToAttachAgain,
	namedInRefusal,
	withoutAttachment,
	type ComposeAttachment
} from '../../../src/routes/mail/mail-compose-attachments';

const megabyte = 1024 * 1024;
const labels = {
	uploading: '올리는 중',
	overLimit: '25 MB 초과 · 보낼 수 없음',
	uploadFailed: '올리지 못했어요',
	attachAgain: '지우고 다시 첨부해 주세요',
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

	test('names each uploaded file by its place in the store and leaves out the refused, the unfinished and the removed', () => {
		const [first, refused, second, unfinished] = attached([], [report, recording, receipt, report]);
		const uploaded = [
			{ ...first, state: 'done' as const, stagedObject: 'company-1/person/person-1/upload/a' },
			refused,
			{ ...second, state: 'done' as const, stagedObject: 'company-1/person/person-1/upload/b' },
			unfinished
		];

		const payload = composeDraftPayload({ ...emptyComposeDraft, to: 'sample@example.com', subject: 'Report', body: 'Attached.', attachments: uploaded });
		const withoutReceipt = composeDraftPayload({ ...emptyComposeDraft, to: 'sample@example.com', attachments: withoutAttachment(uploaded, second.id) });

		expect(payload.attachments).toEqual(['company-1/person/person-1/upload/a', 'company-1/person/person-1/upload/b']);
		expect(withoutReceipt.attachments).toEqual(['company-1/person/person-1/upload/a']);
	});

	test('names no attachments when the draft carries none', () => {
		expect('attachments' in composeDraftPayload({ ...emptyComposeDraft, to: 'sample@example.com' })).toBe(false);
	});

	test('describes an upload by how much of it has been sent', () => {
		const [uploading] = attached([], [report]);

		expect(attachmentDescription({ ...uploading, sentBytes: 4.2 * megabyte }, labels)).toBe('올리는 중 · 42%');
		expect(attachmentDescription({ ...uploading, state: 'done' }, labels)).toBe(`${10 * megabyte} B`);
		expect(attachmentDescription({ ...uploading, state: 'error', failure: 'uploadFailed' }, labels)).toBe('올리지 못했어요');
	});
});

describe('a send refused for an upload that is gone', () => {
	const staged = attached([], [report, receipt]).map((attachment, index) => ({ ...attachment, state: 'done' as const, stagedObject: `company/person/member/upload/${index}` }));
	const refusal = 'company/person/member/upload/1: company/person/member/upload/1 is no longer among the files sample@example.com uploaded; attach it again';

	test('names the file the refusal names, and only that one', () => {
		expect(namedInRefusal(staged, refusal).map((attachment) => attachment.file.name)).toEqual(['receipt.jpg']);
	});

	test('marks it to attach again, which holds the next send until it is removed', () => {
		const marked = markedToAttachAgain(staged, namedInRefusal(staged, refusal), refusal);

		expect(marked.map((attachment) => attachment.failure)).toEqual([null, 'attachAgain']);
		expect(attachmentDescription(marked[1], labels)).toBe('지우고 다시 첨부해 주세요');
		expect(isAnyToAttachAgain(marked)).toBe(true);
		expect(isAnyToAttachAgain(withoutAttachment(marked, marked[1].id))).toBe(false);
	});
});
