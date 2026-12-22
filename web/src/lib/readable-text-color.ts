import { normalizeColor } from '$lib/color-picker-palette';

export type RGB = [number, number, number];

const lightText = '#ffffff';
const darkText = '#18181b';

export function readableTextColor(background: string): string {
	return hexContrastRatio(lightText, background) >= hexContrastRatio(darkText, background) ? lightText : darkText;
}

export function hexContrastRatio(foreground: string, background: string): number {
	return rgbContrastRatio(rgbOfHex(normalizeColor(foreground)), rgbOfHex(normalizeColor(background)));
}

export function rgbContrastRatio(foreground: RGB, background: RGB): number {
	const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
	return (lighter + 0.05) / (darker + 0.05);
}

function rgbOfHex(hex: string): RGB {
	return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function relativeLuminance([red, green, blue]: RGB): number {
	return 0.2126 * channelLuminance(red) + 0.7152 * channelLuminance(green) + 0.0722 * channelLuminance(blue);
}

function channelLuminance(channel: number): number {
	const value = channel / 255;
	return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
