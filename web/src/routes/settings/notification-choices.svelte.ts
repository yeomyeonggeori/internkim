import {
	attendanceReaches,
	isAttendanceReach,
	isTaskReach,
	notificationCategories,
	taskReaches,
	type NotificationCategory,
	type TaskReach
} from '$lib/notifications/categories';
import {
	chooseAttendanceReach,
	chooseNotificationCategory,
	chooseTaskReach,
	type NotificationChoice,
	type NotificationSettings
} from '$lib/notifications/settings';
import { toast } from 'svelte-sonner';
import { notificationSettingsRead } from './settings-reads';
import type { companySettingsText } from './text';

type NotificationChoicesText = Pick<(typeof companySettingsText)['ko'], 'notifyLoadFailed' | 'notifyFailed'>;

export const reachOff = 'off';

export type ReachCategory = 'attendance' | 'task';
export type ReachOption = TaskReach | typeof reachOff;

export const reachOptions: Record<ReachCategory, readonly ReachOption[]> = {
	attendance: [...attendanceReaches, reachOff],
	task: [...taskReaches, reachOff]
};

const toldOnlyToAdministrators: NotificationCategory = 'leave';

export function hasReach(category: NotificationCategory): category is ReachCategory {
	return category === 'attendance' || category === 'task';
}

function reachRank(category: NotificationCategory): number {
	if (category === 'attendance') return 0;
	return category === 'task' ? 1 : 2;
}

function unansweredChoicesFor(isAdmin: boolean): NotificationChoice[] {
	return notificationCategories.map((category) => ({
		category,
		isOn: false,
		isChoosable: isAdmin || category !== toldOnlyToAdministrators
	}));
}

function withChoice(settings: NotificationSettings, category: NotificationCategory, isOn: boolean): NotificationSettings {
	return {
		...settings,
		categories: settings.categories.map((choice) => (choice.category === category ? { ...choice, isOn } : choice))
	};
}

function withReach(settings: NotificationSettings, category: ReachCategory, chosen: string): NotificationSettings | undefined {
	if (category === 'attendance' && isAttendanceReach(chosen)) return { ...settings, attendanceReach: chosen };
	if (category === 'task' && isTaskReach(chosen)) return { ...settings, taskReach: chosen };
	return undefined;
}

function saveReach(category: ReachCategory, chosen: NotificationSettings): Promise<NotificationSettings> {
	return category === 'attendance' ? chooseAttendanceReach(chosen.attendanceReach) : chooseTaskReach(chosen.taskReach);
}

export class NotificationChoices {
	settings = $state<NotificationSettings | undefined>(notificationSettingsRead.value);
	isLoading = $state(notificationSettingsRead.value === undefined);

	private readonly text: NotificationChoicesText;
	private isDisposed = false;

	constructor(text: NotificationChoicesText) {
		this.text = text;
	}

	async load(): Promise<void> {
		const shown = this.settings;
		try {
			const next = await notificationSettingsRead.read();
			if (!this.isDisposed && this.settings === shown) this.settings = next;
		} catch {
			if (!this.isDisposed) toast.error(this.text.notifyLoadFailed);
		} finally {
			if (!this.isDisposed) this.isLoading = false;
		}
	}

	dispose(): void {
		this.isDisposed = true;
	}

	shownTo(isAdmin: boolean): NotificationChoice[] {
		return (this.settings?.categories ?? (this.isLoading ? unansweredChoicesFor(isAdmin) : []))
			.filter((choice) => choice.isChoosable)
			.toSorted((left, right) => reachRank(left.category) - reachRank(right.category));
	}

	reachOf(category: ReachCategory, isOn: boolean): ReachOption | undefined {
		if (!this.settings) return undefined;
		if (!isOn) return reachOff;
		return category === 'attendance' ? this.settings.attendanceReach : this.settings.taskReach;
	}

	async choose(category: NotificationCategory, wanted: boolean): Promise<void> {
		if (!this.settings) return;
		await this.change(withChoice(this.settings, category, wanted), () => chooseNotificationCategory(category, wanted));
	}

	async chooseReach(category: ReachCategory, chosen: string): Promise<void> {
		if (chosen === reachOff) return this.choose(category, false);
		if (!this.settings) return;
		const narrowed = withReach(this.settings, category, chosen);
		if (!narrowed) return;
		await this.change(withChoice(narrowed, category, true), () => saveReach(category, narrowed));
	}

	private async change(expected: NotificationSettings, save: () => Promise<NotificationSettings>): Promise<void> {
		const previous = this.settings;
		this.settings = expected;
		try {
			this.settings = await save();
			notificationSettingsRead.remember(this.settings);
		} catch {
			this.settings = previous;
			toast.error(this.text.notifyFailed);
		}
	}
}
