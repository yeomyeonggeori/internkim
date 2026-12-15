import { pictureFileEveryBrowserShows } from '$lib/files/heic-picture';
import { cleanPictureOf } from '$lib/images/clean-picture';
import { keepAttachmentForSending, setOwnMessengerPicture } from '$lib/messenger/messenger-api';
import { personPicture } from '$lib/stores/person-picture.svelte';
import { sendMemberPicture } from './send-member-picture';

const formatsEveryBrowserShows = ['image/png', 'image/jpeg', 'image/webp'];

const ownPictureBounds = { maxDimension: 512, quality: 0.85 };

export const ownPictureFormats = [...formatsEveryBrowserShows, 'image/heic', 'image/heif'];

export class PictureFormatRefused extends Error {
	constructor(format: string) {
		super(`a profile picture is one of ${ownPictureFormats.join(', ')}, and this one is ${format || 'of no known format'}`);
		this.name = 'PictureFormatRefused';
	}
}

export async function changeOwnPicture(chosen: File): Promise<void> {
	const shown = await pictureFileEveryBrowserShows(chosen);
	if (!formatsEveryBrowserShows.includes(shown.type)) throw new PictureFormatRefused(shown.type);
	const picture = await cleanPictureOf(shown, ownPictureBounds);
	const kept = await keepAttachmentForSending({ filename: picture.name, contentType: picture.type, content: picture });
	await setOwnMessengerPicture(kept.address);
	await sendMemberPicture(picture);
	await personPicture.readAgain();
}
