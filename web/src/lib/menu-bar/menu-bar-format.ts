import type { PageText } from '$lib/i18n/page-text.svelte';
import type { AgentRunRow } from './agent-runs';
import type { Due } from './my-work';
import type { menuBarText } from './text';
import { shiftDay, weekdayOf, weekdays } from '$lib/time';
import { minutesBetween, type UpcomingEvent } from './upcoming-events';

export type MenuBarText = PageText<typeof menuBarText>;

const minutesInAnHour = 60;

function agoTextOf(updatedAt: string | undefined, now: Date, text: MenuBarText): string {
	const minutes = minutesBetween(updatedAt ?? now, now);
	if (minutes < 1) return text.justNow;
	if (minutes < minutesInAnHour) return text.minutesAgo.replace('{minutes}', String(minutes));
	return text.hoursAgo.replace('{hours}', String(Math.floor(minutes / minutesInAnHour)));
}

export function runNoteTextOf(row: AgentRunRow, now: Date, text: MenuBarText): string | null {
	if (row.kind === 'working') return null;
	return agoTextOf(row.updatedAt, now, text);
}

export function runDetailTextOf(row: AgentRunRow): string | null {
	if (row.kind === 'working') return null;
	return row.detail || null;
}

export function dueTextOf(due: Due, text: MenuBarText): string {
	if (due.kind === 'past') return text.duePast;
	if (due.kind === 'today') return text.dueToday;
	if (due.kind === 'tomorrow') return text.dueTomorrow;
	if (due.kind === 'later') return text.weekdays[due.weekdayIndex] ?? '';
	return '';
}

export function eventDayTextOf(day: string, today: string, text: MenuBarText): string | null {
	if (day <= today) return null;
	if (day === shiftDay(today, 1)) return text.tomorrow;
	return text.weekdays[weekdays.indexOf(weekdayOf(day))] ?? null;
}

export function eventDetailTextOf(event: UpcomingEvent): string {
	return event.location.trim();
}
