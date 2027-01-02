import type { RequestHandler } from './$types';
import { answerWithAnAddress } from '$lib/server/channel-webhook/answer-an-address';
import { newWebhookIn, webhookMade } from '$lib/server/channel-webhook/give-an-address';

export const POST: RequestHandler = (event) =>
	answerWithAnAddress(event, async (giver) => webhookMade(giver, newWebhookIn(await event.request.json().catch(() => undefined))));
