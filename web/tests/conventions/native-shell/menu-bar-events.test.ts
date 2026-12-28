import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { menuBarClockEvent, menuBarClockFailedEvent, menuBarStateEvent, menuBarStateRequestedEvent } from '$lib/native-shell/menu-bar';
import { menuBarIconEvent, menuBarOpenEvent, menuBarSectionsEvent, menuBarStopEvent } from '$lib/native-shell/menu-bar-lists';
import { menuBarUpdateCheckEvent, menuBarUpdateCheckRequestedEvent } from '$lib/native-shell/menu-bar-update-check';

const appSource = new URL('../../../../.dependency/internkim-app/src-tauri/src/', import.meta.url);
const menuBar = new URL('menu_bar.rs', appSource);
const menuBarSections = new URL('menu_bar_sections.rs', appSource);
const menuBarIcon = new URL('menu_bar_icon.rs', appSource);
const menuBarUpdateCheck = new URL('menu_bar_update_check.rs', appSource);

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

	test('the page telling the menu bar a clock failed', () => {
		expect(rustStringConstant(source, 'CLOCK_FAILED_EVENT')).toBe(menuBarClockFailedEvent);
	});
});

describe('the Mac menu bar lists and the page name their events alike', () => {
	test('the page sending the sections', () => {
		expect(rustStringConstant(readFileSync(menuBarSections, 'utf8'), 'SECTIONS_EVENT')).toBe(menuBarSectionsEvent);
	});

	test('the menu asking the page to open a row or a section', () => {
		expect(rustStringConstant(readFileSync(menuBarSections, 'utf8'), 'OPEN_EVENT')).toBe(menuBarOpenEvent);
	});

	test('the menu asking the page to stop a run', () => {
		expect(rustStringConstant(readFileSync(menuBarSections, 'utf8'), 'STOP_EVENT')).toBe(menuBarStopEvent);
	});

	test('the page marking the icon', () => {
		expect(rustStringConstant(readFileSync(menuBarIcon, 'utf8'), 'ICON_EVENT')).toBe(menuBarIconEvent);
	});
});

describe('the Mac menu bar update check and the page name their events alike', () => {
	const source = readFileSync(menuBarUpdateCheck, 'utf8');

	test('the menu asking the page to check for an update', () => {
		expect(rustStringConstant(source, 'CHECK_REQUESTED_EVENT')).toBe(menuBarUpdateCheckRequestedEvent);
	});

	test('the page answering what it found', () => {
		expect(rustStringConstant(source, 'CHECK_EVENT')).toBe(menuBarUpdateCheckEvent);
	});
});
