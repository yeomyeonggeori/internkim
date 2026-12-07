<script lang="ts">
	import type { TaskChildProgress as ChildProgress } from './task-relationships';

	type Props = {
		progress: ChildProgress;
		label: string;
	};

	let { progress, label }: Props = $props();
</script>

<div class="flex items-center gap-2 text-[11px] leading-4 tabular-nums text-muted-foreground" data-task-child-progress>
	<span class="shrink-0">{progress.completed} / {progress.total}</span>
	<div
		class="flex h-1.5 min-w-0 flex-1 gap-0.5 overflow-hidden rounded-full"
		role="progressbar"
		aria-label={label}
		aria-valuemin="0"
		aria-valuemax={progress.total}
		aria-valuenow={progress.completed}
	>
		{#each Array.from({ length: progress.total }) as _, index (index)}
			<span
				class={index < progress.completed ? 'min-w-0 flex-1 bg-success/80' : 'min-w-0 flex-1 bg-success/15'}
				data-task-child-progress-segment
			></span>
		{/each}
	</div>
	<span class="shrink-0">{progress.percent}%</span>
</div>
