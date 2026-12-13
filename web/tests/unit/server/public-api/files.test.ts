import { describe, expect, test } from 'bun:test';
import {
	contentTypeOffered,
	filenameOffered,
	largestFileAnAttachmentCanBe,
	mayWriteAFile,
	oversizeRefusal,
	sizeTheHeaderClaims
} from '$lib/server/public-api/files';

describe('what a key has to carry to put a file anywhere', () => {
	test('is more than reading, because keeping bytes is a write', () => {
		expect(mayWriteAFile('read')).toBe(false);
		expect(mayWriteAFile('write')).toBe(true);
		expect(mayWriteAFile('delete')).toBe(true);
	});
});

describe('the ceiling on one file', () => {
	test('is the 25 MB a workspace attachment may be', () => {
		expect(largestFileAnAttachmentCanBe).toBe(26_214_400);
		expect(oversizeRefusal(largestFileAnAttachmentCanBe)).toBeNull();
		expect(oversizeRefusal(0)).toBeNull();
	});

	test('names itself and the size when it refuses', () => {
		const refusal = oversizeRefusal(largestFileAnAttachmentCanBe + 1);
		expect(refusal).toContain('26214401');
		expect(refusal).toContain('26214400');
	});

	test('is read from the length the caller claims before the body is read at all', () => {
		const oversize = new Request('https://api.example.test/v1/files', {
			method: 'POST',
			headers: { 'Content-Length': '99999999' }
		});
		expect(sizeTheHeaderClaims(oversize)).toBe(99_999_999);
		expect(sizeTheHeaderClaims(new Request('https://api.example.test/v1/files'))).toBeNull();
	});
});

describe('what the call says about the file itself', () => {
	test('is the content type it was sent with, or nothing named', () => {
		const png = new Request('https://api.example.test/v1/files', {
			method: 'POST',
			headers: { 'Content-Type': 'image/png' },
			body: 'x'
		});
		expect(contentTypeOffered(png)).toBe('image/png');
		expect(contentTypeOffered(new Request('https://api.example.test/v1/files'))).toBe(
			'application/octet-stream'
		);
	});

	test('is a filename only when the caller offered one', () => {
		expect(filenameOffered(new URL('https://api.example.test/v1/files?filename=report.pdf'))).toBe(
			'report.pdf'
		);
		expect(filenameOffered(new URL('https://api.example.test/v1/files'))).toBe('');
	});
});
