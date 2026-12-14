import { z } from 'zod';
import { createPersistentCache } from '$lib/cache/persistent-cache';
import { invokeTool } from '$lib/public-api-call';
import { supabaseAuthSession } from '$lib/supabase-session';

const personConsentSchema = z.object({ hasConsented: z.boolean(), consentedAt: z.string() });

const accountsThatConsented = createPersistentCache<boolean>({
	storagePrefix: 'internkim.member-consent.v1.',
	ttlMs: 30 * 24 * 60 * 60 * 1000,
	validate: (stored) => (stored === true ? true : null)
});

export async function hasMemberConsented(accountID: string): Promise<boolean> {
	if (accountsThatConsented.get(accountID)) return true;
	const answered = personConsentSchema.parse(await invokeTool<unknown>('person_consent_get', {}));
	if (answered.hasConsented) accountsThatConsented.set(accountID, true);
	return answered.hasConsented;
}

export async function recordMemberConsent(): Promise<void> {
	const accountID = (await supabaseAuthSession())?.user.id;
	if (!accountID) throw new Error('sign in first, so there is somebody whose consent to record');
	const answered = personConsentSchema.parse(await invokeTool<unknown>('person_consent_add', {}));
	if (!answered.hasConsented) throw new Error('person_consent_add answered that nothing was recorded');
	accountsThatConsented.set(accountID, true);
}
