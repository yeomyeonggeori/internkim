import { describe, expect, test } from 'bun:test';
import { inboxPreviewOf } from '../../../src/lib/messenger/inbox-preview';

describe('an inbox preview', () => {
	test('names a picture sent without words instead of leaving the row blank', () => {
		expect(inboxPreviewOf({ text: '', attachmentKinds: ['image'] }, 'ko')).toBe('[사진]');
		expect(inboxPreviewOf({ text: '', attachmentKinds: ['image', 'image', 'file'] }, 'en')).toBe('[Photo] [File]');
	});

	test('keeps the words and names what came with them', () => {
		expect(inboxPreviewOf({ text: '**영수증** 보냅니다', attachmentKinds: ['image'] }, 'ko')).toBe('영수증 보냅니다 [사진]');
	});

	test('reads a message without files as its plain text', () => {
		expect(inboxPreviewOf({ text: '회의 *3시*로 옮겨요', attachmentKinds: [] }, 'ko')).toBe('회의 3시로 옮겨요');
	});
});
