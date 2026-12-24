const minuteMilliseconds = 60_000;
const hourMilliseconds = 60 * minuteMilliseconds;
const dayMilliseconds = 24 * hourMilliseconds;

export function exactMoment(isoTime: string): string {
	return new Date(isoTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function timeSince(isoTime: string, now: number, locale: string, justNow: string): string {
	const elapsed = now - Date.parse(isoTime);
	if (elapsed < minuteMilliseconds) return justNow;
	const relativeTime = new Intl.RelativeTimeFormat(locale);
	if (elapsed < hourMilliseconds) return relativeTime.format(-Math.floor(elapsed / minuteMilliseconds), 'minute');
	if (elapsed < dayMilliseconds) return relativeTime.format(-Math.floor(elapsed / hourMilliseconds), 'hour');
	return relativeTime.format(-Math.floor(elapsed / dayMilliseconds), 'day');
}
