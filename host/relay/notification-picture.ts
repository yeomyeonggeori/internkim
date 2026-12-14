import { digestPattern } from '../../web/src/lib/file-store/address';
import { reasonOf } from './failure';
import type { KeptCopy } from './messenger-copies';
import { readTimeLimitMilliseconds, withinTimeLimit } from './time-limit';

export const largestNotificationPictureBytes = 5 * 1024 * 1024;

const pictureContentTypes = new Set(['image/jpeg', 'image/png', 'image/gif']);

export type NotificationPictureSources = {
	keptCopyOf: (digest: string) => Promise<KeptCopy | null>;
	report: (line: string) => void;
	timeLimitMilliseconds?: number;
};

export type ArrivedPicture = { pictureDigest: string; pictureContentType: string };

export async function notificationPicturePathOf(
	arrived: ArrivedPicture,
	sources: NotificationPictureSources
): Promise<string> {
	if (!pictureContentTypes.has(arrived.pictureContentType)) return '';
	if (!digestPattern.test(arrived.pictureDigest)) return '';

	try {
		const kept = await withinTimeLimit(
			sources.keptCopyOf(arrived.pictureDigest),
			sources.timeLimitMilliseconds ?? readTimeLimitMilliseconds
		);
		return kept && kept.sizeBytes <= largestNotificationPictureBytes ? kept.path : '';
	} catch (thrown) {
		sources.report(`message picture ${arrived.pictureDigest} not shown in the notification: ${reasonOf(thrown)}`);
		return '';
	}
}
