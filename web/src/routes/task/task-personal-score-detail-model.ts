import { scorePeriodsOf, type ScorePeriod } from '$lib/task/task-scores';
import { currentTaskMember } from './task-workspace-model';
import type { TaskSummary } from './task-types';

export type TaskPersonalScoreDetail = {
	memberName: string;
	overallScore: number;
	weekly: TaskPersonalScorePeriod;
	monthly: TaskPersonalScorePeriod;
};

export type TaskPersonalScorePeriod = {
	rows: ScorePeriod[];
	totalScore: number;
};

export function buildTaskPersonalScoreDetail(summary: TaskSummary | null): TaskPersonalScoreDetail | null {
	const member = currentTaskMember(summary);
	const scored = summary?.report?.people.find((person) => person.personID === member?.id);
	if (!scored) return null;
	return {
		memberName: scored.name,
		overallScore: scored.score,
		weekly: { rows: scorePeriodsOf(scored.weeklyDistancesKm), totalScore: scored.weeklyScore },
		monthly: { rows: scorePeriodsOf(scored.monthlyDistancesKm), totalScore: scored.monthlyScore }
	};
}
