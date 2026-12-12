import { describe, expect, test } from 'bun:test';
import { filesOfAttachments, type FetchFile } from '../../../../src/lib/server/email-api/email-attachments';
import { ResendRefusal } from '../../../../src/lib/server/email-api/resend-refusal';

function answering(responses: Record<string, Response>): FetchFile {
	return (url) => Promise.resolve(responses[url] ?? new Response('missing', { status: 404 }));
}

async function refusalOf(attempt: Promise<unknown>): Promise<string> {
	try {
		await attempt;
	} catch (thrown) {
		if (thrown instanceof ResendRefusal) return thrown.errorName;
		throw thrown;
	}
	throw new Error('the attachments were taken');
}

describe('the files an email carries', () => {
	test('decodes base64 content and names an inline image by its content id', async () => {
		const [file] = await filesOfAttachments([{ filename: 'logo.png', content: btoa('PNG'), content_id: 'logo', content_type: 'image/png' }]);
		expect(new TextDecoder().decode(file.bytes)).toBe('PNG');
		expect(file).toMatchObject({ filename: 'logo', contentType: 'image/png' });
	});

	test('fetches a path, following a redirect to another public address', async () => {
		const fetchFile = answering({
			'https://files.example.com/report': new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/report.pdf' } }),
			'https://cdn.example.com/report.pdf': new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })
		});
		const [file] = await filesOfAttachments([{ path: 'https://files.example.com/report' }], fetchFile);
		expect(file).toMatchObject({ filename: 'report', contentType: 'application/pdf' });
		expect(new TextDecoder().decode(file.bytes)).toBe('%PDF');
	});

	test('refuses a redirect into a private network', async () => {
		const fetchFile = answering({
			'https://files.example.com/report': new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } })
		});
		expect(await refusalOf(filesOfAttachments([{ path: 'https://files.example.com/report' }], fetchFile))).toBe('invalid_attachment');
	});

	test('refuses plain http, content that is not base64, and two files under one name', async () => {
		expect(await refusalOf(filesOfAttachments([{ path: 'http://example.com/a.pdf' }]))).toBe('invalid_attachment');
		expect(await refusalOf(filesOfAttachments([{ filename: 'a.txt', content: 'not base64!' }]))).toBe('invalid_attachment');
		expect(await refusalOf(filesOfAttachments([{ filename: 'a.txt', content: btoa('a') }, { filename: 'a.txt', content: btoa('b') }]))).toBe('invalid_attachment');
	});

	test('refuses a fetched file past the size one email may carry', async () => {
		const fetchFile = answering({
			'https://files.example.com/huge.bin': new Response('x', { headers: { 'content-length': String(26 * 1024 * 1024) } })
		});
		expect(await refusalOf(filesOfAttachments([{ path: 'https://files.example.com/huge.bin' }], fetchFile))).toBe('validation_error');
	});
});
