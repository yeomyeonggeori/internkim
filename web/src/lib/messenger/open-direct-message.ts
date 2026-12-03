import { goto } from '$app/navigation';
import { companyPathOf, companySlugOf } from '$lib/company-path';
import { createLazyModule } from '$lib/lazy';
import { externalIDFor, fetchMessengerDirectory } from './messenger-directory';

export type DirectMessageOpening = 'opened' | 'no-messenger-account';

const channelAPI = createLazyModule(() => import('$lib/components/channel/channel-api'));

export async function openDirectMessageWith(person: { memberID: string; email: string }, pathname: string): Promise<DirectMessageOpening> {
	const [directory, api] = await Promise.all([fetchMessengerDirectory(), channelAPI.load()]);
	const externalID = externalIDFor(person, directory);
	if (!externalID) return 'no-messenger-account';
	const channelID = await api.ensureDirectMessage(externalID);
	await goto(`${companyPathOf(companySlugOf(pathname), '/messenger')}?channel=${encodeURIComponent(channelID)}`);
	return 'opened';
}
