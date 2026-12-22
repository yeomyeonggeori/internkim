import { describe, expect, test } from 'bun:test';
import { hexContrastRatio, readableTextColor } from '../../src/lib/readable-text-color';

const white = '#ffffff';
const dark = '#18181b';

describe('text on a chosen color', () => {
	test('is white on a dark color and dark on a light one', () => {
		expect(readableTextColor('#234f94')).toBe(white);
		expect(readableTextColor('#475569')).toBe(white);
		expect(readableTextColor('#f3da92')).toBe(dark);
		expect(readableTextColor('#ffffff')).toBe(dark);
	});

	test('is the more readable of the two for every color on the wheel', () => {
		for (let red = 0; red <= 255; red += 51) {
			for (let green = 0; green <= 255; green += 51) {
				for (let blue = 0; blue <= 255; blue += 51) {
					const color = `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
					const best = Math.max(hexContrastRatio(white, color), hexContrastRatio(dark, color));
					expect(hexContrastRatio(readableTextColor(color), color)).toBe(best);
					expect(best).toBeGreaterThan(4.2);
				}
			}
		}
	});

	test('reads a short or badly written color without failing', () => {
		expect(readableTextColor('#FFF')).toBe(dark);
		expect(readableTextColor('not a color')).toBe(white);
	});
});
