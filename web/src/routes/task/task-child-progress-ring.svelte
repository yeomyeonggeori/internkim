<script lang="ts">
	import type { TaskChildProgress } from './task-relationships';

	type Props = {
		progress: TaskChildProgress;
		label: string;
	};

	let { progress, label }: Props = $props();

	const ringLength = 2 * Math.PI * 5;
</script>

<span
	class="inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-xs tabular-nums text-muted-foreground"
	role="img"
	aria-label={label}
>
	<svg viewBox="0 0 14 14" class="size-3.5 -rotate-90" aria-hidden="true">
		<circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-opacity="0.3" stroke-width="2" />
		<circle
			cx="7"
			cy="7"
			r="5"
			fill="none"
			stroke-width="2"
			class="stroke-success"
			stroke-dasharray={ringLength}
			stroke-dashoffset={ringLength * (1 - progress.percent / 100)}
		/>
	</svg>
	<span aria-hidden="true">{progress.completed} / {progress.total}</span>
</span>
