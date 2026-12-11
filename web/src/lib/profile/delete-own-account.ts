import { invokeTool, isRefusalCode } from '$lib/public-api-call';

export type OwnAccountDeletion = 'deleted' | 'lastMember' | 'lastAdministrator';

export async function deleteOwnAccount(): Promise<OwnAccountDeletion> {
	try {
		await invokeTool('person_account_delete', {});
		return 'deleted';
	} catch (refusal) {
		if (isRefusalCode(refusal, 'person_is_last_member')) return 'lastMember';
		if (isRefusalCode(refusal, 'person_is_last_administrator')) return 'lastAdministrator';
		throw refusal;
	}
}
