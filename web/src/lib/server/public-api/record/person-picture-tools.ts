import { z } from 'zod';
import type { Environment } from '$lib/server/agent-request';
import type { PersonPictureSetInput, PersonPictureSetResult } from '../catalog/person-picture';
import { callCompany } from '../company-call';
import { showMemberPicture, stagedForTheMessenger, uploadedPictureEveryBrowserShows, type PictureOwner } from '../picture-keep';
import { HostBehind, RecordMoved, ServiceUnanswered } from '../refusal';
import type { RecordContext } from './company';

export const messengerPictureCapability = 'person.api.picture';

const noMessengerAccountStatus = 409;
const refusalSchema = z.object({ error: z.string() });

export function refusalOfARelayWithout(capability: string): string {
	return `${capability} is asked for by a member, and none was named`;
}

export async function personPictureSet(
	context: RecordContext,
	{ attachments: [attachment] }: PersonPictureSetInput,
	environment: Environment
): Promise<PersonPictureSetResult> {
	const owner = { caller: context.caller, record: context.accountDirectory, companyID: context.companyID, memberID: context.requesterID };
	const picture = await uploadedPictureEveryBrowserShows(owner, attachment.trim());
	await showInTheMessenger(environment, owner, await stagedForTheMessenger(owner, picture));
	await showMemberPicture(owner, picture);
	return { personID: context.requesterID };
}

async function showInTheMessenger(environment: Environment, { companyID, memberID }: PictureOwner, object: string): Promise<void> {
	const answer = await callCompany(environment, companyID, messengerPictureCapability, { memberID, object });
	if (answer.status < 300) return;
	const reason = refusalSchema.safeParse(answer.body).data?.error ?? `the company answered ${answer.status}`;
	if (answer.status === noMessengerAccountStatus) {
		throw new RecordMoved(`the picture was not changed: ${reason}. The requester links one in the app's settings, and then this can be called again`, 'messenger_not_linked');
	}
	if (reason === refusalOfARelayWithout(messengerPictureCapability)) {
		throw new HostBehind("the picture was not changed, because person_picture_set is newer than the release the company's computer runs. An administrator updates it under Host in the app's settings.");
	}
	throw new ServiceUnanswered(`the picture was not changed, because the messenger did not take it: ${reason}`, 'messenger_unavailable');
}
