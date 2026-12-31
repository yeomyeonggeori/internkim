export const memberPicturePath = '/member/profile-image';

export const drawnPictureFormat = 'image/png';

export const drawnPictureSize = 256;

export const pictureFormatsEveryBrowserShows = ['image/png', 'image/jpeg', 'image/webp'];

export const keptPictureFormats = [...pictureFormatsEveryBrowserShows, 'image/gif', 'image/heic', 'image/heif'];

export const largestKeptPictureBytes = 5 * 1024 * 1024;

function isOneOf(formats: string[]): (contentType: string) => boolean {
	return (contentType) => formats.includes(contentType.split(';')[0].trim().toLowerCase());
}

export const isKeptPictureFormat = isOneOf(keptPictureFormats);

export const isPictureFormatEveryBrowserShows = isOneOf(pictureFormatsEveryBrowserShows);

export function acceptedMemberPicture(picture: Blob): Blob {
	if (!isKeptPictureFormat(picture.type)) {
		throw new Error(`the messenger picture is ${picture.type}, which a member picture cannot be`);
	}
	return picture;
}
