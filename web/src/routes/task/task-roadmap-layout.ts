export const taskRoadmapColumnsClass =
	'grid grid-cols-[15.5rem_3rem_minmax(0,1fr)_3rem] @[1024px]/task:grid-cols-[20rem_3rem_minmax(0,1fr)_3rem] @max-[639px]/task:grid-cols-[3rem_minmax(0,1fr)_3rem]';

const redDayShade = 'color-mix(in srgb, var(--muted) 45%, transparent)';

export type TaskRoadmapDaySpan = {
	firstDay: number;
	lastDay: number;
};

export type TaskRoadmapLabelPlace = 'inside' | 'after' | 'before';

const shortBarDayCount = 2;

export function taskRoadmapLabelPlace(span: TaskRoadmapDaySpan, totalDays: number): TaskRoadmapLabelPlace {
	if (span.lastDay - span.firstDay + 1 > shortBarDayCount) return 'inside';
	return span.lastDay + shortBarDayCount < totalDays ? 'after' : 'before';
}

function percentOf(dayCount: number, totalDays: number): string {
	return `${(dayCount / Math.max(1, totalDays)) * 100}%`;
}

export function taskRoadmapSpanStyle(span: TaskRoadmapDaySpan, totalDays: number): string {
	const left = percentOf(span.firstDay, totalDays);
	const width = percentOf(span.lastDay - span.firstDay + 1, totalDays);
	return `left: calc(${left} + 2px); width: calc(${width} - 4px)`;
}

export function taskRoadmapTodayLineLeft(todayIndex: number, totalDays: number): string {
	return percentOf(todayIndex + 0.5, totalDays);
}

export function taskRoadmapRedDayBackground(redDays: boolean[]): string {
	const stops = redDays.map((red, index) => `${red ? redDayShade : 'transparent'} ${percentOf(index, redDays.length)} ${percentOf(index + 1, redDays.length)}`);
	return `linear-gradient(to right, ${stops.join(', ')})`;
}
