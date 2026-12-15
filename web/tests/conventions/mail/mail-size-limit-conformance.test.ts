import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { largestMailAttachmentsBytes } from '../../../src/lib/mail/mail-size-limit';

const attachmentRead = readFileSync(join(import.meta.dir, '..', '..', '..', '..', 'internal', 'mail', 'message_attachment_read.go'), 'utf8');

function bytesTheHostLetsOneMailCarry(): number {
	const declared = /const LargestAttachmentBytes = (\d+) << (\d+)/.exec(attachmentRead);
	if (!declared) throw new Error('internal/mail/message_attachment_read.go no longer declares LargestAttachmentBytes as a shift');
	return Number(declared[1]) * 2 ** Number(declared[2]);
}

describe('the most a mail may carry in attachments', () => {
	test('is what the host refuses past when it sends', () => {
		expect(largestMailAttachmentsBytes).toBe(bytesTheHostLetsOneMailCarry());
	});
});
