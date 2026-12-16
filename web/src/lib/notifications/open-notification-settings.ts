import { isInsideTauriShell, shellPlatform } from '$lib/native-shell/shell';
import { openInDefaultBrowser } from '$lib/native-shell/external-links-tauri';
import { attendanceWidgetShell } from '$lib/widget/attendance-widget-bridge';

export const macNotificationSettingsURL = 'x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=ai.intern.kim';

const settingsPlatforms = ['ios', 'android', 'macos'];

export function canOpenNotificationSettings(): boolean {
	return isInsideTauriShell() && settingsPlatforms.includes(shellPlatform());
}

export async function openNotificationSettings(): Promise<void> {
	const platform = shellPlatform();
	if (!canOpenNotificationSettings()) {
		throw new Error(`notification settings open only inside the iOS, Android or Mac app, and this is ${platform}`);
	}
	if (platform === 'macos') return openInDefaultBrowser(macNotificationSettingsURL);
	const shell = await attendanceWidgetShell();
	if (!shell) throw new Error(`the ${platform} app offers no settings command to open notification settings with`);
	await shell.widget.openSettings();
}
