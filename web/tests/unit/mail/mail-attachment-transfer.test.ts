import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

import type { MailAttachment, MailMessage } from '../../../src/routes/mail/mail-types';

type TransferProgress = (copiedBytes: number, totalBytes: number) => void;

const copied: { capability: string; body: Record<string, unknown> }[] = [];
const signed: { address: string; downloadAs?: string }[] = [];
const downloaded: { address: string; filename: string }[] = [];
const toolsInvoked: string[] = [];

const centralPlane = { ...(await import('../../../src/lib/supabase')) };
const companyTransfer = { ...(await import('../../../src/lib/transfer/company-transfer')) };
const publicAPICall = { ...(await import('../../../src/lib/public-api-call')) };

mock.module('../../../src/lib/supabase', () => ({ ...centralPlane, isSupabaseConfigured: () => true }));

mock.module('../../../src/lib/transfer/company-transfer', () => ({
	...companyTransfer,
	copiedForReading: async (capability: string, body: Record<string, unknown>, onProgress?: TransferProgress) => {
		copied.push({ capability, body });
		onProgress?.(4_000_000, 8_000_000);
		return { address: 'https://company.supabase.test/storage/v1/object/asset/company/person/member/transfer/key', sizeBytes: 8_000_000 };
	},
	signedForReading: async (address: string, downloadAs?: string) => {
		signed.push({ address, downloadAs });
		return `${address}?token=signed`;
	}
}));

mock.module('../../../src/lib/files/download', () => ({
	downloadFile: async (address: string, filename: string) => {
		downloaded.push({ address, filename });
	}
}));

mock.module('../../../src/lib/public-api-call', () => ({
	...publicAPICall,
	invokeTool: async (name: string) => {
		toolsInvoked.push(name);
		return {};
	}
}));

const { downloadMailAttachment } = await import('../../../src/routes/mail/mail-attachment-transfer');

const message: MailMessage = { uid: 42, mailbox: 'Work/Reports', subject: 'Quarterly', from: 'sender@example.com', date: '', preview: '', isRead: true };
const report: MailAttachment = { partID: '1.2', filename: '분기 보고.pdf', contentType: 'application/pdf', size: 8_000_000, contentID: '', isInline: false };

beforeEach(() => {
	copied.length = 0;
	signed.length = 0;
	downloaded.length = 0;
	toolsInvoked.length = 0;
});

afterAll(() => {
	mock.module('../../../src/lib/supabase', () => centralPlane);
	mock.module('../../../src/lib/transfer/company-transfer', () => companyTransfer);
	mock.module('../../../src/lib/public-api-call', () => publicAPICall);
});

describe('downloading a mail attachment', () => {
	test('copies the part through the company computer into the store and downloads the signed copy by its name', async () => {
		const progress: number[] = [];

		await downloadMailAttachment(message, report, (copiedBytes, totalBytes) => progress.push(copiedBytes / totalBytes));

		expect(copied).toEqual([{ capability: 'person.mail.attachment.download', body: { mailbox: 'Work/Reports', messageUID: '42', partID: '1.2' } }]);
		expect(signed).toEqual([{ address: 'https://company.supabase.test/storage/v1/object/asset/company/person/member/transfer/key', downloadAs: '분기 보고.pdf' }]);
		expect(downloaded).toEqual([
			{ address: 'https://company.supabase.test/storage/v1/object/asset/company/person/member/transfer/key?token=signed', filename: '분기 보고.pdf' }
		]);
		expect(progress).toEqual([0.5]);
		expect(toolsInvoked).toEqual([]);
	});

	test('names a part that carries no filename by its part number', async () => {
		await downloadMailAttachment(message, { ...report, filename: '' });

		expect(downloaded[0]?.filename).toBe('attachment-1.2');
	});
});
