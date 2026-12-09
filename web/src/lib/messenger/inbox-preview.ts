import { bodyWithAttachmentLabels } from '../../../../supabase/functions/_shared/attachment-labels.ts';
import type { Locale } from '$lib/i18n/locale';
import type { InboxEntry } from './channel-over-bridge';
import { messagePlainText } from './message-plain-text';

export function inboxPreviewOf(entry: Pick<InboxEntry, 'text' | 'attachmentKinds'>, locale: Locale): string {
	return bodyWithAttachmentLabels(messagePlainText(entry.text), entry.attachmentKinds, locale);
}
