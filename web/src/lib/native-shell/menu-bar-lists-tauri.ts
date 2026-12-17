import { emit, listen } from '@tauri-apps/api/event';
import { keepMenuBarListsInStep, type MenuBarListsPlace } from '$lib/menu-bar/menu-bar-lists-sync.svelte';
import { appUpdatePlatform } from './app-update';
import { emptyMenuBarLists, type MenuBarListEvents } from './menu-bar-lists';
import { shellPlatform } from './shell';

const tauriEvents: MenuBarListEvents = {
	listen: (event, handler) => listen<unknown>(event, (message) => handler(message.payload)),
	emit
};

export function feedMenuBarListsFromThisPage(place: MenuBarListsPlace | null): () => void {
	if (shellPlatform() !== appUpdatePlatform) return () => {};
	if (place) return keepMenuBarListsInStep(tauriEvents, place);
	emptyMenuBarLists(tauriEvents);
	return () => {};
}
