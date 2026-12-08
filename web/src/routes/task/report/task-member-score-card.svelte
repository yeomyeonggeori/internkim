<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import TaskPersonalScoreDialog from '../task-personal-score-dialog.svelte';
	import type { TaskSummary } from '../task-types';
	import { taskText } from '../text';
	import type { TaskMemberScoreSection } from './task-report-data';
	import TaskMemberScoreList from './task-member-score-list.svelte';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type TaskReportText = PageText<typeof taskText>['report'];

	type Props = {
		section: TaskMemberScoreSection;
		summary: TaskSummary | null;
		text: TaskReportText;
		showEmpty?: boolean;
	};

	let { section, summary, text, showEmpty = true }: Props = $props();

	function formatValue(value: number, unit: string): string {
		return `${value}${unit}`;
	}
</script>

<Card.Root class="@container flex h-full min-h-[28rem] min-w-0 w-full flex-col">
	<Card.Header class="pb-3">
		<div class="flex flex-col gap-3 @[420px]:flex-row @[420px]:items-start @[420px]:justify-between">
			<div class="min-w-0 space-y-1">
				<Card.Title class="text-base">{section.title}</Card.Title>
				{#if section.description}
					<Card.Description class="text-sm leading-snug">{section.description}</Card.Description>
				{/if}
				<Card.Description class="text-xs font-medium leading-snug tabular-nums">
					{section.teamAverageLabel}: {formatValue(section.averageValue, section.unit)}
				</Card.Description>
			</div>
			<TaskPersonalScoreDialog {summary} {text} {showEmpty} />
		</div>
	</Card.Header>
	<Card.Content class="min-h-0 flex-1">
		{#if section.rows.length === 0}
			{#if showEmpty}<Empty.Root><Empty.Header><Empty.Title>{section.emptyLabel}</Empty.Title></Empty.Header></Empty.Root>{/if}
		{:else}
			<TaskMemberScoreList {section} members={summary?.members ?? []} />
		{/if}
	</Card.Content>
</Card.Root>
