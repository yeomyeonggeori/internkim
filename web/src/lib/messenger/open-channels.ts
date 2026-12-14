import { CachedRead } from '$lib/cached-read.svelte';
import { onMessengerCacheReset } from './cache-scope';
import { fetchOpenChannels } from './messenger-api';

export const openChannelsRead = new CachedRead(fetchOpenChannels);

onMessengerCacheReset(() => openChannelsRead.forget());
