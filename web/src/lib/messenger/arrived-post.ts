import { asPost, type MessengerPost } from './messenger-api';
import { personalMessageSchema } from './personal-message-schema';

export function postOfArrival(arrival: unknown): MessengerPost | undefined {
	if (typeof arrival !== 'object' || arrival === null || !('message' in arrival)) return undefined;
	const parsed = personalMessageSchema.safeParse(arrival.message);
	if (!parsed.success) return undefined;
	const carried = parsed.data;
	if (!('conversationID' in arrival) || arrival.conversationID !== carried.conversationID) return undefined;
	if (!('messageID' in arrival) || arrival.messageID !== carried.id) return undefined;
	return asPost(carried);
}
