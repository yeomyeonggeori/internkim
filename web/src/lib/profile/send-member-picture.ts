import { memberAccessToken } from '$lib/public-api-call';
import { memberPicturePath } from './member-picture';

export async function sendMemberPicture(picture: Blob): Promise<void> {
	const { pictureEveryBrowserShows } = await import('$lib/files/heic-picture');
	const shown = await pictureEveryBrowserShows(picture);
	const carried = new FormData();
	carried.set('file', new File([shown], 'picture', { type: shown.type }));
	const response = await fetch(`/api/v1${memberPicturePath}`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${await memberAccessToken()}` },
		body: carried
	});
	if (!response.ok) {
		const said = (await response.text()).trim();
		throw new Error(said || `the member picture endpoint answered ${response.status}`);
	}
}
