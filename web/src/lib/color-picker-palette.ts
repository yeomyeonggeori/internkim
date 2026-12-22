import { averageSaturation } from '$lib/color-hsl';

export const paletteColumnCount = 9;

export const colorPickerPalette = [
	'#f4b0a8', '#f7c196', '#f3da92', '#aedbb4', '#9bd9d2', '#a9cdf5', '#c9c0f6', '#f3b6d3', '#c3cad4',
	'#cc453e', '#e8894a', '#e6b53d', '#38824f', '#1f817b', '#3273d3', '#7560d8', '#c04585', '#64748b',
	'#8f2f2c', '#99501f', '#7d5d12', '#245f40', '#155c5f', '#234f94', '#4d3d9b', '#8a2f64', '#3b4656'
] as const;

export const fallbackPickerColor = '#64748b';

export const paletteSaturation = averageSaturation(colorPickerPalette);

const defaultColorOrder = [
	'#3273d3', '#e8894a', '#38824f', '#7560d8', '#e6b53d', '#1f817b', '#c04585', '#cc453e',
	'#a9cdf5', '#f7c196', '#aedbb4', '#c9c0f6', '#f3da92', '#9bd9d2', '#f3b6d3', '#f4b0a8',
	'#234f94', '#99501f', '#245f40', '#4d3d9b', '#7d5d12', '#155c5f', '#8a2f64', '#8f2f2c'
] as const satisfies readonly (typeof colorPickerPalette)[number][];

export function paletteColorAt(index: number): string {
	return defaultColorOrder[Math.abs(index) % defaultColorOrder.length];
}

export function parseHexColor(value: string): string | null {
	const trimmedValue = value.trim().toLowerCase();
	if (/^#[0-9a-f]{6}$/.test(trimmedValue)) return trimmedValue;
	if (/^#[0-9a-f]{3}$/.test(trimmedValue)) {
		const [, red, green, blue] = trimmedValue;
		return `#${red}${red}${green}${green}${blue}${blue}`;
	}
	return null;
}

export function normalizeColor(value: string): string {
	return parseHexColor(value) ?? fallbackPickerColor;
}
