import { emit, listen } from '@tauri-apps/api/event';
import { keepMenuBarListsInStep, type MenuBarListsPlace } from '$lib/menu-bar/menu-bar-lists-sync.svelte';
import { appUpdatePlatform } from './app-update';
import { shellPlatform } from './shell';

export function feedMenuBarListsFromThisPage(place: MenuBarListsPlace): () => void {
	if (shellPlatform() !== appUpdatePlatform) return () => {};
	return keepMenuBarListsInStep(
		{
			listen: (event, handler) => listen<unknown>(event, (message) => handler(message.payload)),
			emit
		},
		place
	);
}
