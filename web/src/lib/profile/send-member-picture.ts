import { memberAccessToken } from '$lib/public-api-call';
import { stagedInTheStore } from '$lib/transfer/company-transfer';
import { memberPicturePath } from './member-picture';

export async function sendMemberPicture(picture: Blob): Promise<void> {
	const { pictureEveryBrowserShows } = await import('$lib/files/heic-picture');
	const shown = await pictureEveryBrowserShows(picture);
	const storagePath = await stagedInTheStore(shown, shown.type);
	const response = await fetch(`/api/v1${memberPicturePath}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${await memberAccessToken()}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ storagePath })
	});
	if (!response.ok) {
		const said = (await response.text()).trim();
		throw new Error(said || `the member picture endpoint answered ${response.status}`);
	}
}
