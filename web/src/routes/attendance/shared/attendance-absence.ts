import type { AttendanceAbsence } from '../attendance-context.svelte';

export function absencesForDate(
	absences: AttendanceAbsence[],
	date: string,
	email: string
): AttendanceAbsence[] {
	return absences.filter((absence) => absence.date === date && absence.email === email && !absence.canceledAt);
}
