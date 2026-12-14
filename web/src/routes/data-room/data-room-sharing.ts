import { CachedRead } from '$lib/cached-read.svelte';
import { dataRoomLinksSchema } from '$lib/data-room/links';
import { circleListResultSchema } from '$lib/data-room/schemas';
import { invokeTool } from '$lib/public-api-call';

export const dataRoomLinksRead = new CachedRead(() =>
	invokeTool('dataroom_links_get', {}).then((answer) => dataRoomLinksSchema.parse(answer))
);

export const dataRoomCirclesRead = new CachedRead(() =>
	invokeTool('circle_list', {}).then((answer) => circleListResultSchema.parse(answer).circles)
);
