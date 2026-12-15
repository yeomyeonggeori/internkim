import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import {
	mailFileAttachments,
	mailHTMLContentIDs,
	mailHTMLWithInlineImages,
	mailInlineImageAttachments
} from '../../../src/routes/mail/mail-message-attachments';
import { showInlineImages } from '../../../src/routes/mail/mail-message-frame';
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

	test('are put into the mail already shown as each opens, leaving the rest of it alone', () => {
		const { document } = new Window();
		document.body.innerHTML = `<p>견적서</p><img src="cid:logo@example.com"><div style="background: url(cid:photo@example.com)"></div><img src="cid:missing@example.com">`;
		const frame = { contentDocument: document, addEventListener: () => undefined, removeEventListener: () => undefined };
		const addresses = new Map([['logo@example.com', 'https://store.test/logo?token=a'], ['photo@example.com', 'https://store.test/photo?token=b']]);

		for (const opened of [1, 2]) Reflect.apply(showInlineImages(new Map([...addresses].slice(0, opened))), undefined, [frame]);

		expect(document.body.innerHTML).toBe(
			`<p>견적서</p><img src="https://store.test/logo?token=a"><div style="background: url(https://store.test/photo?token=b)"></div><img src="cid:missing@example.com">`
		);
	});
});
