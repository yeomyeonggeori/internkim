import type { z } from 'zod';
import type { personTimeZoneUpdateInputSchema, personTimeZoneUpdateResultSchema } from '../catalog/people';
import type { RecordContext } from './company';
import { refusalOfPostgresError } from '../refusal';

export type PersonTimeZoneUpdateInput = z.infer<typeof personTimeZoneUpdateInputSchema>;

export type PersonTimeZoneUpdateResult = z.infer<typeof personTimeZoneUpdateResultSchema>;

export async function personTimeZoneUpdate(
	context: RecordContext,
	input: PersonTimeZoneUpdateInput
): Promise<PersonTimeZoneUpdateResult> {
	const { error } = await context.caller.rpc('member_timezone_set', { chosen: input.timeZone });
	if (error) throw refusalOfPostgresError(error);
	return { personID: context.requesterID, timeZone: input.timeZone };
}
