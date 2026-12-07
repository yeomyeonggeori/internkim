import {
	dayIn,
	formatWallDate,
	formatWallTime,
	instantOfWall,
	isValidTimeZone,
	timeIn,
	wallDateTimeIn,
	type WallDateTime
} from './time';

export type CompanyDateTime = WallDateTime;

export { isValidTimeZone };

export function companyDateTimeOf(instant: Date, timeZone: string): CompanyDateTime {
	return wallDateTimeIn(instant, timeZone);
}

export function companyDateOf(instant: Date, timeZone: string): string {
	return dayIn(timeZone, instant);
}

export function companyTimeOf(instant: Date, timeZone: string): string {
	return timeIn(timeZone, instant);
}

export function companyDateString(moment: CompanyDateTime): string {
	return formatWallDate(moment);
}

export function companyTimeString(moment: CompanyDateTime): string {
	return formatWallTime(moment);
}

export function companyInstantOf(day: string, time: string, timeZone: string): string | undefined {
	return instantOfWall(day, time, timeZone);
}
