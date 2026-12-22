import { describe, expect, test } from 'bun:test';
import {
	colorPickerPalette,
	fallbackPickerColor,
	normalizeColor,
	paletteColorAt,
	paletteColumnCount
} from '../../src/lib/color-picker-palette';
import { hexContrastRatio, readableTextColor } from '../../src/lib/readable-text-color';

describe('color picker palette', () => {
	test('every color keeps its label readable', () => {
		const unreadableColors = [...colorPickerPalette, fallbackPickerColor].filter(
			(color) => hexContrastRatio(readableTextColor(color), color) < 4.5
		);

		expect(unreadableColors).toEqual([]);
	});

	test('fills whole rows without duplicates', () => {
		expect(colorPickerPalette.length % paletteColumnCount).toBe(0);
		expect(new Set(colorPickerPalette).size).toBe(colorPickerPalette.length);
	});

	test('gives as many labels their own default color as it can before repeating', () => {
		const defaults = Array.from({ length: 24 }, (_, index) => paletteColorAt(index));

		expect(new Set(defaults).size).toBe(24);
		expect(paletteColorAt(24)).toBe(paletteColorAt(0));
	});

	test('normalizes shorthand and invalid colors', () => {
		expect(normalizeColor('#ABC')).toBe('#aabbcc');
		expect(normalizeColor(' #2563EB ')).toBe('#2563eb');
		expect(normalizeColor('blue')).toBe(fallbackPickerColor);
	});
});
