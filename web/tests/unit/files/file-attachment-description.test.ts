import { describe, expect, test } from 'bun:test';

import { receivingDescription } from '../../../src/lib/files/file-attachment-description';

function receivingProgress(receivedBytes: number, totalBytes: number) {
	return { receivedBytes, totalBytes, fraction: totalBytes > 0 ? receivedBytes / totalBytes : null };
}

describe('what a file attachment says while it is received', () => {
	test('counts the bytes received against the total the transfer reports', () => {
		expect(receivingDescription('받는 중', receivingProgress(120 * 1024, 340 * 1024), 0)).toBe('받는 중 · 120 / 340 KB');
	});

	test('counts against the size the attachment was listed with when the transfer has not said its total', () => {
		expect(receivingDescription('받는 중', receivingProgress(2 * 1024 * 1024, 0), 8 * 1024 * 1024)).toBe('받는 중 · 2.0 / 8.0 MB');
	});

	test('says only that it is receiving before any size is known', () => {
		expect(receivingDescription('받는 중', receivingProgress(0, 0), 0)).toBe('받는 중');
	});
});
