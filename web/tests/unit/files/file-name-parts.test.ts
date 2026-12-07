import { describe, expect, test } from 'bun:test';
import { splitForMiddleTruncation } from '../../../src/lib/files/file-name-parts';

describe('splitForMiddleTruncation', () => {
	test('keeps the extension and the end of the name in the tail', () => {
		expect(splitForMiddleTruncation('2026-분기-실적-보고서-최종본-v3.pdf')).toEqual({ head: '2026-분기-실적-보고서-', tail: '최종본-v3.pdf' });
	});

	test('keeps the end of a name without an extension', () => {
		expect(splitForMiddleTruncation('quarterly-report-draft')).toEqual({ head: 'quarterly-report', tail: '-draft' });
		expect(splitForMiddleTruncation('.environment-settings')).toEqual({ head: '.environment-se', tail: 'ttings' });
	});

	test('leaves a name too short to split whole in the head', () => {
		expect(splitForMiddleTruncation('memo.txt')).toEqual({ head: 'memo.txt', tail: '' });
	});

	test('never splits a character made of two code units', () => {
		const parts = splitForMiddleTruncation('😀😀😀😀😀😀😀😀.png');
		expect(parts.head).toBe('😀😀');
		expect(parts.tail).toBe('😀😀😀😀😀😀.png');
	});
});
