import { mondayOf, shiftDay } from '$lib/time';
import { scoreOfDistances, scorePeriodCount } from './task-scores';
import { taskSizes } from './task-sizes';
import { taskWeekCodeForDateISO } from './task-week-code';
import type { LabelledDistances, TaskReport, TaskReportPerson, TaskReportTrend } from './task-report-contract';

export type CompletedTask = {
	participantIDs: string[];
	business: string;
	type: string;
	size: string;
	completedOn: string;
};

export type ReportedPerson = { personID: string; name: string };

type MeasuredTask = CompletedTask & { distanceKm: number };

const daysInAWeek = 7;
const millisecondsPerDay = 24 * 60 * 60 * 1000;
const distanceBySizeName = new Map(taskSizes().map((size) => [size.name, size.distanceKm]));

export function taskReportSpan(weekStart: string): { firstDay: string; lastDay: string } {
	const monthStart = monthStartOf(weekStart);
	const monthEnd = shiftDay(monthsAfter(monthStart, 1), -1);
	const weekEnd = shiftDay(weekStart, daysInAWeek - 1);
	return {
		firstDay: monthsAfter(monthStart, 1 - scorePeriodCount),
		lastDay: monthEnd > weekEnd ? monthEnd : weekEnd
	};
}

export function taskReportOf(
	tasks: CompletedTask[],
	people: ReportedPerson[],
	weekStart: string
): Omit<TaskReport, 'sizes'> {
	const measured = tasks.map(withItsDistance).filter((task) => task.distanceKm > 0);
	const scored = people.map((person) => scoredPerson(person, measured, weekStart)).sort(byScoreThenName);
	const weekEnd = shiftDay(weekStart, daysInAWeek - 1);
	const inTheWeek = measured.filter((task) => task.completedOn >= weekStart && task.completedOn <= weekEnd);
	const monthStart = monthStartOf(weekStart);
	return {
		weekCode: taskWeekCodeForDateISO(weekStart),
		weekStart,
		weekEnd,
		averageScore: averageAboveZero(scored.map((person) => person.score)),
		people: scored,
		days: daysFrom(weekStart, daysInAWeek).map((date) => reportedDay(date, inTheWeek)),
		businesses: distancesBy(inTheWeek, (task) => task.business),
		weeklyTrend: trendOf(measured, weekDaysOf(weekStart), weekDaysOf(shiftDay(weekStart, -daysInAWeek))),
		monthlyTrend: trendOf(measured, monthDaysOf(monthStart), monthDaysOf(monthsAfter(monthStart, -1)))
	};
}

function withItsDistance(task: CompletedTask): MeasuredTask {
	return { ...task, distanceKm: distanceBySizeName.get(task.size.trim().toUpperCase()) ?? 0 };
}

function scoredPerson(person: ReportedPerson, tasks: MeasuredTask[], weekStart: string): TaskReportPerson {
	const own = tasks.filter((task) => task.participantIDs.includes(person.personID));
	const weeklyDistancesKm = distancesByPeriod(own, (task) => weeksBefore(weekStart, task.completedOn));
	const monthlyDistancesKm = distancesByPeriod(own, (task) => monthsBefore(weekStart, task.completedOn));
	const weekly = scoreOfDistances(weeklyDistancesKm);
	const monthly = scoreOfDistances(monthlyDistancesKm);
	return {
		...person,
		score: Math.round((weekly + monthly) / 2),
		weeklyScore: Math.round(weekly),
		monthlyScore: Math.round(monthly),
		weeklyDistancesKm,
		monthlyDistancesKm
	};
}

function byScoreThenName(left: TaskReportPerson, right: TaskReportPerson): number {
	return right.score - left.score || left.name.localeCompare(right.name);
}

function distancesByPeriod(tasks: MeasuredTask[], periodOf: (task: MeasuredTask) => number): number[] {
	return Array.from({ length: scorePeriodCount }, (_, period) =>
		totalDistance(tasks.filter((task) => periodOf(task) === period))
	);
}

function reportedDay(date: string, tasks: MeasuredTask[]): TaskReport['days'][number] {
	const completed = tasks.filter((task) => task.completedOn === date);
	return {
		date,
		distanceKm: totalDistance(completed),
		types: distancesBy(completed, (task) => task.type)
	};
}

function distancesBy(tasks: MeasuredTask[], labelOf: (task: MeasuredTask) => string): LabelledDistances {
	return [...Map.groupBy(tasks, labelOf)]
		.map(([name, labelled]) => ({ name, distanceKm: totalDistance(labelled) }))
		.sort((left, right) => right.distanceKm - left.distanceKm || left.name.localeCompare(right.name));
}

function trendOf(tasks: MeasuredTask[], currentDays: string[], previousDays: string[]): TaskReportTrend {
	return { currentKm: runningDistances(tasks, currentDays), previousKm: runningDistances(tasks, previousDays) };
}

function runningDistances(tasks: MeasuredTask[], days: string[]): number[] {
	const inThePeriod = tasks.filter((task) => task.completedOn >= days[0]);
	return days.map((day) => totalDistance(inThePeriod.filter((task) => task.completedOn <= day)));
}

function totalDistance(tasks: MeasuredTask[]): number {
	return tasks.reduce((total, task) => total + task.distanceKm, 0);
}

function averageAboveZero(scores: number[]): number {
	const above = scores.filter((score) => score > 0);
	if (above.length === 0) return 0;
	return Math.round(above.reduce((total, score) => total + score, 0) / above.length);
}

function weeksBefore(weekStart: string, day: string): number {
	return (Date.parse(weekStart) - Date.parse(mondayOf(day))) / (daysInAWeek * millisecondsPerDay);
}

function monthsBefore(weekStart: string, day: string): number {
	return monthNumberOf(weekStart) - monthNumberOf(day);
}

function monthNumberOf(day: string): number {
	const [year, month] = day.split('-').map(Number);
	return year * 12 + month - 1;
}

function monthStartOf(day: string): string {
	return `${day.slice(0, 7)}-01`;
}

function monthsAfter(monthStart: string, months: number): string {
	const monthNumber = monthNumberOf(monthStart) + months;
	const year = Math.floor(monthNumber / 12);
	return `${year}-${String((monthNumber % 12) + 1).padStart(2, '0')}-01`;
}

function weekDaysOf(weekStart: string): string[] {
	return daysFrom(weekStart, daysInAWeek);
}

function monthDaysOf(monthStart: string): string[] {
	const dayCount = Number(shiftDay(monthsAfter(monthStart, 1), -1).slice(8));
	return daysFrom(monthStart, dayCount);
}

function daysFrom(firstDay: string, dayCount: number): string[] {
	return Array.from({ length: dayCount }, (_, index) => shiftDay(firstDay, index));
}
