import { describe, expect, test } from 'bun:test';
import { statusFillClass, statusIconClass } from '../../src/routes/task/task-style';

describe('flow status icon styles', () => {
	const cases: Array<[string, string]> = [
		['completed', 'text-success'],
		['in_progress', 'text-[#0284c7]'],
		['planned', 'text-[#d97706]'],
		['requested', 'text-[#64748b]'],
		['paused', 'text-[#7c3aed]'],
		['rejected', 'text-[#dc2626]'],
		['stopped', 'text-[#dc2626]']
	];

	for (const [status, expected] of cases) {
		test(`uses the palette for ${status}`, () => {
			expect(statusIconClass(status)).toBe(expected);
		});
	}

	test('fills with the same hue the icon uses', () => {
		for (const [status] of cases) {
			expect(statusFillClass(status).replace('bg-', '')).toBe(statusIconClass(status).replace('text-', ''));
		}
	});

	test('uses the muted icon color for an unknown status', () => {
		expect(statusIconClass('알 수 없음')).toBe('text-muted-foreground');
	});
});
