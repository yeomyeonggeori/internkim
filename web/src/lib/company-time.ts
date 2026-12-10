import { dayIn, isValidTimeZone, timeIn } from './time';

export { isValidTimeZone };

export function companyDateOf(instant: Date, timeZone: string): string {
	return dayIn(timeZone, instant);
}

export function companyTimeOf(instant: Date, timeZone: string): string {
	return timeIn(timeZone, instant);
}
