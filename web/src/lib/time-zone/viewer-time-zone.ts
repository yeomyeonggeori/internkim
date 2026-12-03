import { companyTimeOf } from '../company-time';

export function deviceTimeZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function viewerTimeOf(instant: string | Date): string {
	return companyTimeOf(new Date(instant), deviceTimeZone());
}
