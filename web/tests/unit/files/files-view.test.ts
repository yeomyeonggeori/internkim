import { describe, expect, test } from 'bun:test';
import { formatFileSize } from '../../../src/lib/files/view';
import { fileTypeOf } from '../../../src/lib/files/file-types';
import { previewKindOf } from '../../../src/lib/files/preview/kind';

describe('formatFileSize', () => {
	test('keeps bytes under one kilobyte', () => {
		expect(formatFileSize(612)).toBe('612 B');
	});

	test('rounds kilobytes with one decimal under ten', () => {
		expect(formatFileSize(4213)).toBe('4.1 KB');
	});

	test('rounds larger units to whole numbers', () => {
		expect(formatFileSize(18244)).toBe('18 KB');
		expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB');
	});
});

describe('fileTypeOf', () => {
	test('labels a file with its extension in capitals', () => {
		expect(fileTypeOf('business-plan.hwp')).toMatchObject({
			category: 'document',
			label: 'HWP'
		});
		expect(fileTypeOf('Q3 ledger.XLSX')).toMatchObject({
			category: 'spreadsheet',
			label: 'XLSX'
		});
	});

	test('shortens a known extension too long for the band', () => {
		expect(fileTypeOf('schema.graphql').label).toBe('GQL');
	});

	test('labels an unknown extension on a neutral page', () => {
		expect(fileTypeOf('drawing.dwg')).toMatchObject({
			category: 'file',
			label: 'DWG',
			color: 'text-zinc-500'
		});
	});

	test('leaves a name without an extension unlabelled', () => {
		expect(fileTypeOf('README').label).toBe('');
		expect(fileTypeOf('.hidden').label).toBe('');
	});

	test('gives every format the preview can draw a known kind', () => {
		const drawn = [
			'a.pdf',
			'a.png',
			'a.avif',
			'a.xlsx',
			'a.xlsm',
			'a.ods',
			'a.csv',
			'a.pptx',
			'a.docx',
			'a.html',
			'a.md',
			'a.txt',
			'a.log',
			'a.json'
		];
		for (const name of drawn) {
			expect(previewKindOf(name)).not.toBe('none');
			expect(fileTypeOf(name).category).not.toBe('file');
		}
	});
});
