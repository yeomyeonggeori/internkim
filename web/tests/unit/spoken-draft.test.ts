import { expect, test } from 'bun:test';
import { spokenInto } from '../../src/lib/voice/spoken-draft';

test('what was said becomes the message when nothing was written', () => {
	expect(spokenInto('', '내일 회의 잡아 줘')).toBe('내일 회의 잡아 줘');
	expect(spokenInto('  ', '내일 회의 잡아 줘')).toBe('내일 회의 잡아 줘');
});

test('what was said follows what was already written', () => {
	expect(spokenInto('박예시와 ', '내일 회의 잡아 줘')).toBe('박예시와 내일 회의 잡아 줘');
});
