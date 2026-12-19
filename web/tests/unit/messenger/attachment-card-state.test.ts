import { describe, expect, test } from 'bun:test';
import { attachmentStateOf, formatAttachmentSize, formatReceivedBytes } from '../../../src/lib/components/channel/channel-attachments';

describe('what an attachment card says while its file is fetched', () => {
	test('shimmers while the relay is still copying the file', () => {
		expect(attachmentStateOf(undefined, 'loading')).toBe('processing');
	});

	test('says it could not be loaded once nothing came back', () => {
		expect(attachmentStateOf(undefined, 'failed')).toBe('error');
	});

	test('is plain once there is an address to open', () => {
		expect(attachmentStateOf('https://company.supabase.co/signed', 'ready')).toBe('done');
	});

	test('a file the message itself addresses never shimmers', () => {
		expect(attachmentStateOf('https://relay.example.com/file.png', 'unasked')).toBe('done');
		expect(attachmentStateOf(undefined, 'unasked')).toBe('done');
	});
});

describe('what an attachment card says beside the file name', () => {
	test('gives the size, leaving the kind to the name and its icon', () => {
		expect(formatAttachmentSize(18_432)).toBe('18 KB');
	});

	test('says nothing when the size is unknown', () => {
		expect(formatAttachmentSize(undefined)).toBe('');
		expect(formatAttachmentSize(0)).toBe('');
	});
});

describe('what an attachment card says while it is downloaded', () => {
	test('counts what arrived in the unit of the whole file', () => {
		expect(formatReceivedBytes(10_171_187, 24_222_105)).toBe('9.7 / 23.1 MB');
		expect(formatReceivedBytes(512, 18_432)).toBe('1 / 18 KB');
	});

	test('counts only what arrived when the size is unknown', () => {
		expect(formatReceivedBytes(2_097_152, 0)).toBe('2.0 MB');
	});
});
