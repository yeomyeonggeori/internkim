import { browser } from '$app/environment';
import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
import type { LayoutLoad } from './$types';

export const ssr = false;

export const load: LayoutLoad = async ({ parent }) => {
	if (!browser) return {};
	const { session } = await parent();
	if (session?.authenticated) {
		void myAttendanceToday.load();
	}
	return {};
};
