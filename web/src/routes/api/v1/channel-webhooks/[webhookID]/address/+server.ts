import type { RequestHandler } from './$types';
import { answerWithAnAddress } from '$lib/server/channel-webhook/answer-an-address';
import { webhookAddressReplaced } from '$lib/server/channel-webhook/give-an-address';

export const POST: RequestHandler = (event) => answerWithAnAddress(event, (giver) => webhookAddressReplaced(giver, event.params.webhookID));
