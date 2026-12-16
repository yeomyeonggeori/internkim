import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { menuBarClockEvent, menuBarStateEvent, menuBarStateRequestedEvent } from '$lib/native-shell/menu-bar';

const menuBar = new URL('../../../../.dependency/internkim-app/src-tauri/src/menu_bar.rs', import.meta.url);

function rustStringConstant(source: string, name: string): string {
	return source.match(new RegExp(`^pub const ${name}: &str = "([^"]*)";$`, 'm'))?.[1] ?? '';
}

describe('the Mac menu bar and the page name their events alike', () => {
	const source = readFileSync(menuBar, 'utf8');

	test('the menu asking what the page knows', () => {
		expect(rustStringConstant(source, 'STATE_REQUESTED_EVENT')).toBe(menuBarStateRequestedEvent);
	});

	test('the page answering', () => {
		expect(rustStringConstant(source, 'STATE_EVENT')).toBe(menuBarStateEvent);
	});

	test('the menu asking for a clock', () => {
		expect(rustStringConstant(source, 'CLOCK_EVENT')).toBe(menuBarClockEvent);
	});
});
