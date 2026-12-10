import { z } from 'zod';
import type { RecordContext } from './company';
import type { PersonConsentResult } from '../catalog/consent';
import { refusalOfPostgresError } from '../refusal';

const consentMomentSchema = z.string().nullable();

function consentAnswered(name: string, answered: unknown): PersonConsentResult {
	const parsed = consentMomentSchema.safeParse(answered);
	if (!parsed.success) throw new Error(`${name} answered ${JSON.stringify(answered)}, which is not a moment or nothing`);
	const consentedAt = parsed.data === null ? '' : new Date(parsed.data).toISOString();
	return { hasConsented: consentedAt !== '', consentedAt };
}

async function consentCalled(context: RecordContext, name: string): Promise<PersonConsentResult> {
	const { data, error } = await context.caller.rpc(name);
	if (error) throw refusalOfPostgresError(error);
	return consentAnswered(name, data);
}

export function personConsentGet(context: RecordContext): Promise<PersonConsentResult> {
	return consentCalled(context, 'member_consent_get');
}

export async function personConsentAdd(context: RecordContext): Promise<PersonConsentResult> {
	const recorded = await consentCalled(context, 'member_consent_add');
	if (!recorded.hasConsented) throw new Error('member_consent_add recorded nothing, so the requester has no member row to keep a consent on');
	return recorded;
}
