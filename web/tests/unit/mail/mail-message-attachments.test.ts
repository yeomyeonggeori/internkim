import { describe, expect, test } from 'bun:test';

import {
	mailAttachmentBlob,
	mailFileAttachments,
	mailHTMLContentIDs,
	mailHTMLWithInlineImages,
	mailInlineImageAttachments
} from '../../../src/routes/mail/mail-message-attachments';
import type { MailAttachment } from '../../../src/routes/mail/mail-types';

const logo: MailAttachment = { partID: '1.2', filename: '', contentType: 'image/png', size: 300, contentID: 'logo@example.com', isInline: true };
const unusedPicture: MailAttachment = { partID: '3', filename: 'photo.jpg', contentType: 'image/jpeg', size: 900, contentID: 'photo@example.com', isInline: true };
const report: MailAttachment = { partID: '2', filename: 'report.pdf', contentType: 'application/pdf', size: 1200, contentID: '', isInline: false };

describe('mail inline images', () => {
	test('substitutes every cid: citation of a loaded image and leaves the rest', () => {
		const html = `<img src="cid:logo@example.com"><img src='cid:logo%40example.com'><div style="background:url(cid:logo@example.com)"></div><img src="cid:missing@example.com">`;
		const urls = new Map([['logo@example.com', 'blob:https://example.com/logo']]);

		expect(mailHTMLWithInlineImages(html, urls)).toBe(
			`<img src="blob:https://example.com/logo"><img src='blob:https://example.com/logo'><div style="background:url(blob:https://example.com/logo)"></div><img src="cid:missing@example.com">`
		);
	});

	test('leaves the HTML as it is when no image has loaded', () => {
		const html = '<img src="cid:logo@example.com">';
		expect(mailHTMLWithInlineImages(html, new Map())).toBe(html);
	});

	test('reads the content IDs an HTML body cites, decoding percent escapes', () => {
		expect(mailHTMLContentIDs('<img src="CID:logo%40example.com"><img src="cid:bad%E0">')).toEqual(new Set(['logo@example.com', 'bad%E0']));
	});

	test('shows as a file every attachment the body does not cite as an image', () => {
		const attachments = [logo, unusedPicture, report];
		const html = '<p><img src="cid:logo@example.com"></p>';

		expect(mailInlineImageAttachments(attachments, html)).toEqual([logo]);
		expect(mailFileAttachments(attachments, html)).toEqual([unusedPicture, report]);
		expect(mailFileAttachments(attachments, '')).toEqual(attachments);
	});

	test('turns base64 content into the bytes it encodes', async () => {
		const blob = mailAttachmentBlob({ filename: 'report.pdf', contentType: 'application/pdf', contentBase64: 'JVBERi0xLjQK' });

		expect(blob.type).toBe('application/pdf');
		expect(await blob.text()).toBe('%PDF-1.4\n');
	});
});
