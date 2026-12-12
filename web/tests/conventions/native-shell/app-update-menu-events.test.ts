import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { appUpdateCheckHeardEvent, appUpdateCheckRequestedEvent } from '$lib/native-shell/app-update-menu';

const appMenu = new URL('../../../../.dependency/internkim-app/src-tauri/src/app_update_menu.rs', import.meta.url);

function rustStringConstant(source: string, name: string): string {
	return source.match(new RegExp(`^pub const ${name}: &str = "([^"]*)";$`, 'm'))?.[1] ?? '';
}

describe('the Mac app menu and the page name their update check events alike', () => {
	const source = readFileSync(appMenu, 'utf8');

	test('the request the menu sends', () => {
		expect(rustStringConstant(source, 'CHECK_REQUESTED_EVENT')).toBe(appUpdateCheckRequestedEvent);
	});

	test('the answer the menu waits for', () => {
		expect(rustStringConstant(source, 'CHECK_HEARD_EVENT')).toBe(appUpdateCheckHeardEvent);
	});
});
