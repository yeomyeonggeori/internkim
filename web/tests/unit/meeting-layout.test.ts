import { describe, expect, test } from 'bun:test';
import { tileLayoutOf } from '../../src/lib/meetings/meeting-layout';

describe('tileLayoutOf', () => {
	test('stacks two people on a tall narrow screen', () => {
		expect(tileLayoutOf(2, 360, 700, 8).columns).toBe(1);
	});

	test('puts two people side by side on a wide screen', () => {
		expect(tileLayoutOf(2, 1200, 600, 8).columns).toBe(2);
	});

	test('fits every tile inside the area', () => {
		const layout = tileLayoutOf(7, 1000, 500, 8);
		const rows = Math.ceil(7 / layout.columns);
		expect(layout.columns * layout.tileWidth + (layout.columns - 1) * 8).toBeLessThanOrEqual(1000);
		expect(rows * (layout.tileWidth * 9) / 16 + (rows - 1) * 8).toBeLessThanOrEqual(500);
	});

	test('answers a zero width before the area is measured', () => {
		expect(tileLayoutOf(3, 0, 0, 8).tileWidth).toBe(0);
	});
});
