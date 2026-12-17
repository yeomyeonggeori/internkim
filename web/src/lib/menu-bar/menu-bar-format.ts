import type { PageText } from '$lib/i18n/page-text.svelte';
import type { AgentRunRow } from './agent-runs';
import { stepKindOf } from './agent-steps';
import type { Due } from './my-work';
import type { menuBarText } from './text';
import { hasStarted, minutesBetween, type TodayEvent } from './today-events';

export type MenuBarText = PageText<typeof menuBarText>;

const minutesInAnHour = 60;
const minutesInADay = 24 * minutesInAnHour;

function agoTextOf(updatedAt: string | undefined, now: Date, text: MenuBarText): string {
	const minutes = minutesBetween(updatedAt ?? now, now);
	if (minutes < 1) return text.justNow;
	if (minutes < minutesInAnHour) return text.minutesAgo.replace('{minutes}', String(minutes));
	return text.hoursAgo.replace('{hours}', String(Math.floor(minutes / minutesInAnHour)));
}

export function runStateTextOf(row: AgentRunRow, now: Date, text: MenuBarText): string {
	if (row.kind === 'working') return text.runWorking;
	if (row.kind === 'needs_you') return text.runNeedsYou;
	const state = row.kind === 'failed' ? text.runFailed : text.runDone;
	return `${state}${text.summarySeparator}${agoTextOf(row.updatedAt, now, text)}`;
}

export function runDetailTextOf(row: AgentRunRow, text: MenuBarText): string | null {
	if (row.kind === 'working') return row.stepTitle ? text.steps[stepKindOf(row.stepTitle)] : null;
	return row.detail || null;
}

export function dueTextOf(due: Due, text: MenuBarText): string {
	if (due.kind === 'past') return text.duePast;
	if (due.kind === 'today') return text.dueToday;
	if (due.kind === 'tomorrow') return text.dueTomorrow;
	if (due.kind === 'later') return text.weekdays[due.weekdayIndex] ?? '';
	return '';
}

function durationTextOf(minutes: number, text: MenuBarText): string {
	const hours = Math.floor(minutes / minutesInAnHour);
	const rest = minutes % minutesInAnHour;
	if (hours === 0) return text.durationMinutes.replace('{minutes}', String(rest));
	if (rest === 0) return text.durationHours.replace('{hours}', String(hours));
	return text.durationHoursMinutes.replace('{hours}', String(hours)).replace('{minutes}', String(rest));
}

function startsInTextOf(minutes: number, text: MenuBarText): string {
	const hours = Math.floor(minutes / minutesInAnHour);
	const rest = minutes % minutesInAnHour;
	if (hours === 0) return text.minutesLater.replace('{minutes}', String(rest));
	if (rest === 0) return text.hoursLater.replace('{hours}', String(hours));
	return text.hoursMinutesLater.replace('{hours}', String(hours)).replace('{minutes}', String(rest));
}

function eventLeadTextOf(event: TodayEvent, isNext: boolean, now: Date, text: MenuBarText): string {
	if (event.isWholeDay) return '';
	if (hasStarted(event, now)) return text.eventNow;
	if (isNext) return startsInTextOf(minutesBetween(now, event.startsAt), text);
	return durationTextOf(Math.min(minutesBetween(event.startsAt, event.endsAt), minutesInADay), text);
}

export function eventDetailTextOf(event: TodayEvent, isNext: boolean, now: Date, text: MenuBarText): string {
	return [eventLeadTextOf(event, isNext, now, text), event.location.trim()].filter((part) => part !== '').join(text.summarySeparator);
}
