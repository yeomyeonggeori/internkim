import { ownPath } from '$lib/return-path';
import { attendanceWidgetShell } from './attendance-widget-bridge';
import { followWidgetTapsInTauri } from './attendance-widget-opening-tauri';

export async function goWhereWidgetTapsPoint(go: (path: string) => void): Promise<() => void> {
	if (!(await attendanceWidgetShell())) return () => {};
	let stopped = false;
	await followWidgetTapsInTauri((opened) => {
		const path = ownPath(opened);
		if (path && !stopped) go(path);
	});
	return () => {
		stopped = true;
	};
}
