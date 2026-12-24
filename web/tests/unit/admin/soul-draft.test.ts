import { describe, expect, test } from 'bun:test';
import { soulOf } from '../../../src/routes/admin/soul-document';
import { lineFaultOf, soulDraftOf, soulOfDraft } from '../../../src/routes/admin/soul-draft';

describe('working principle draft', () => {
	test('gives back the principles it was opened with', () => {
		const soul = soulOf({
			schemaVersion: 1,
			values: ['확인한 사실만 말합니다.', '결론부터 씁니다.'],
			boundaries: ['샘플 금지 사항입니다.'],
			tone: { register: 'formal', traits: ['calm'] },
			language: { default: 'ko', matchRequester: true }
		});
		expect(soulOfDraft(soulDraftOf(soul))).toEqual(soul);
	});

	test('keeps a sentence stored over two lines as one sentence', () => {
		const soul = soulOf({ schemaVersion: 1, values: ['확인한 사실만\n말합니다.'] });
		expect(soulOfDraft(soulDraftOf(soul)).values).toEqual(['확인한 사실만 말합니다.']);
	});

	test('finds too many lines and too long a line, and counts a repeated line once', () => {
		const manyLines = Array.from({ length: 100 }, (_, index) => `샘플 원칙 ${index}`).join('\n');
		expect(lineFaultOf('values', manyLines)).toMatchObject({ kind: 'tooMany' });
		expect(lineFaultOf('boundaries', '가'.repeat(1000))).toMatchObject({ kind: 'tooLong' });
		expect(lineFaultOf('workingStyle', '같은 줄\n'.repeat(100))).toBeUndefined();
	});
});
