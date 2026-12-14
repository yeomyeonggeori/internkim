import { writable } from 'svelte/store';
import { registerSignOutCleanup } from '$lib/sign-out-cleanup';

export const lastKnownMailConfigured = writable<boolean | undefined>(undefined);

registerSignOutCleanup(() => lastKnownMailConfigured.set(undefined));
