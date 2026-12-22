import type MonitorOffIcon from '@lucide/svelte/icons/monitor-off';
import { untrack } from 'svelte';

export type NoticeAction = { run: () => unknown; isRunning?: boolean };

export type Notice = {
	icon: typeof MonitorOffIcon;
	title: string;
	detail?: string;
	action?: NoticeAction;
};

class PageNotices {
	shown = $state.raw<Notice[]>([]);

	show = (notice: Notice) => {
		untrack(() => (this.shown = [...this.shown, notice]));
		return () => untrack(() => (this.shown = this.shown.filter((shownNotice) => shownNotice !== notice)));
	};
}

export const pageNotices = new PageNotices();
