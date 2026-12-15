import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

import { unopenedImageAddress } from '../../../src/routes/mail/mail-message-attachments';
import type { MailAttachment, MailMessage } from '../../../src/routes/mail/mail-types';

type TransferProgress = (copiedBytes: number, totalBytes: number) => void;

const opened: { capability: string; body: Record<string, unknown> }[] = [];
let opensAtOnce = 0;
let mostOpensAtOnce = 0;
const downloaded: { address: string; filename: string }[] = [];

const centralPlane = { ...(await import('../../../src/lib/supabase')) };
const companyTransfer = { ...(await import('../../../src/lib/transfer/company-transfer')) };

mock.module('../../../src/lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));

mock.module('../../../src/lib/transfer/company-transfer', () => ({
	...companyTransfer,
	openedThroughTheHost: async (capability: string, body: Record<string, unknown>, onProgress?: TransferProgress) => {
		opened.push({ capability, body });
		opensAtOnce += 1;
		mostOpensAtOnce = Math.max(mostOpensAtOnce, opensAtOnce);
		await Promise.resolve();
		opensAtOnce -= 1;
		if (body.partID === 'refused') throw new Error('the mail server refused');
		onProgress?.(4_000_000, 8_000_000);
		return `https://store.test/${body.partID}?token=signed`;
	}
}));

mock.module('../../../src/lib/files/download', () => ({
	downloadFile: async (address: string, filename: string) => {
		downloaded.push({ address, filename });
	}
}));

const { downloadMailAttachment, openInlineImages } = await import('../../../src/routes/mail/mail-attachment-transfer');

const message: MailMessage = { uid: 42, mailbox: 'Work/Reports', subject: 'Quarterly', from: 'sender@example.com', date: '', preview: '', isRead: true };
const report: MailAttachment = { partID: '1.2', filename: '분기 보고.pdf', contentType: 'application/pdf', size: 8_000_000, contentID: '', isInline: false };

beforeEach(() => {
	opened.length = 0;
	downloaded.length = 0;
});

afterAll(() => {
	mock.module('../../../src/lib/supabase', () => centralPlane);
	mock.module('../../../src/lib/transfer/company-transfer', () => companyTransfer);
});

describe('downloading a mail attachment', () => {
	test('has the company computer open the part and downloads it by its name', async () => {
		const progress: number[] = [];

		await downloadMailAttachment(message, report, (copiedBytes, totalBytes) => progress.push(copiedBytes / totalBytes));

		expect(opened).toEqual([{ capability: 'person.mail.attachment.download', body: { mailbox: 'Work/Reports', messageUID: '42', partID: '1.2', sizeBytes: 8_000_000 } }]);
		expect(downloaded).toEqual([{ address: 'https://store.test/1.2?token=signed', filename: '분기 보고.pdf' }]);
		expect(progress).toEqual([0.5]);
	});

	test('names a part that carries no filename by its part number', async () => {
		await downloadMailAttachment(message, { ...report, filename: '' });

		expect(downloaded[0]?.filename).toBe('attachment-1.2');
	});
});

describe('opening the images a mail shows in its body', () => {
	const picture = (partID: string): MailAttachment => ({ partID, filename: '', contentType: 'image/png', size: 300, contentID: `${partID}@example.com`, isInline: true });

	test('opens a few at a time, and marks one that will not open', async () => {
		const partIDs = Array.from({ length: 12 }, (_, index) => String(index + 2));
		const shown = new Map<string, string>();

		await openInlineImages(message, ['refused', ...partIDs].map(picture), (contentID, address) => shown.set(contentID, address));

		expect(shown.get('refused@example.com')).toBe(unopenedImageAddress);
		expect(partIDs.map((partID) => shown.get(`${partID}@example.com`))).toEqual(partIDs.map((partID) => `https://store.test/${partID}?token=signed`));
		expect(mostOpensAtOnce).toBe(10);
	});
});
