<script lang="ts">
	import type { TaskSummary } from './task-types';
	import { taskText } from './text';
	import TaskMemberScoreCard from './report/task-member-score-card.svelte';
	import TaskReportCard from './report/task-report-card.svelte';
	import type { TaskReportSections } from './report/task-report-data';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type TaskReportText = PageText<typeof taskText>['report'];

	type Props = {
		sections: TaskReportSections;
		summary: TaskSummary | null;
		text: TaskReportText;
		isAwaitingPeople: boolean;
		showEmpty: boolean;
	};

	let { sections, summary, text, isAwaitingPeople, showEmpty }: Props = $props();
</script>

<section class="grid min-w-0 gap-4 @[900px]/task:grid-cols-2">
	<div class="grid min-w-0 gap-4">
		<TaskReportCard section={sections.weeklyStatus} definitions={summary?.definitions} {showEmpty} />
		<TaskReportCard section={sections.businessDistance} definitions={summary?.definitions} {showEmpty} />
	</div>
	<div class="min-w-0">
		<TaskMemberScoreCard section={sections.memberDistance} {summary} {text} {isAwaitingPeople} {showEmpty} />
	</div>
	<TaskReportCard section={sections.weeklyDistanceTrend} definitions={summary?.definitions} {showEmpty} />
	<TaskReportCard section={sections.monthlyDistanceTrend} definitions={summary?.definitions} {showEmpty} />
</section>
