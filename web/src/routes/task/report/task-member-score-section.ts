import type { TaskReportPerson } from '$lib/task/task-report-contract';
import { emptyTrend, percentage } from './task-report-section-helpers';
import type { TaskMemberScoreSection, TaskReportCopy, TaskReportRow, TaskReportSectionLabel } from './task-report-types';

type BuildMemberScoreSectionInput = {
	id: TaskMemberScoreSection['id'];
	labels: TaskReportSectionLabel;
	emptyLabel: string;
	copy: TaskReportCopy;
	people: TaskReportPerson[];
	averageScore: number;
};

export function buildMemberScoreSection(input: BuildMemberScoreSectionInput): TaskMemberScoreSection {
	const total = input.people.reduce((sum, person) => sum + person.score, 0);
	const maxValue = Math.max(1, ...input.people.map((person) => person.score));

	return {
		id: input.id,
		chartKind: 'memberScoreList',
		title: input.labels.title,
		description: input.labels.description,
		unit: input.copy.scoreUnit,
		total,
		maxValue,
		averageValue: input.averageScore,
		alertValue: 0,
		emptyLabel: input.emptyLabel,
		teamAverageLabel: input.copy.teamAverageLabel,
		memberScrollHint: input.copy.memberScrollHint,
		items: [],
		trend: emptyTrend(input.copy.scoreUnit),
		rows: input.people.map((person) => memberScoreRow(person, total, input.copy))
	};
}

function memberScoreRow(person: TaskReportPerson, total: number, copy: TaskReportCopy): TaskReportRow {
	return {
		personID: person.personID,
		label: person.name,
		total: person.score,
		percent: percentage(person.score, total),
		summary: `${copy.weeklyScoreLabel} ${person.weeklyScore}${copy.scoreUnit} · ${copy.monthlyScoreLabel} ${person.monthlyScore}${copy.scoreUnit}`,
		segments: [
			{
				label: copy.memberScoreLabel,
				value: person.score,
				percent: 100,
				tone: 'type',
				colorIndex: 0
			}
		]
	};
}
