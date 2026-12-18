import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
import { pendingReportsRead } from './settings-reads';
import { settingsSectionAvailability, type SettingsAccess, type SettingsSectionBadges } from './settings-sections';

export function pendingReportCount(): number | undefined {
	return pendingReportsRead.value?.totalCount;
}

export function readPendingReportCount(access: SettingsAccess): void {
	if (settingsSectionAvailability('reports', access) !== 'shown') return;
	if (pendingReportsRead.value !== undefined) return;
	pendingReportsRead.read().catch((failure: unknown) => {
		console.warn('the pending report count was not read', { failure });
	});
}

export function pendingReportBadges(description: string): SettingsSectionBadges {
	const label = unreadBadgeLabel({ status: 'exact', value: pendingReportCount() ?? 0 });
	return label ? { reports: { label, description } } : {};
}
