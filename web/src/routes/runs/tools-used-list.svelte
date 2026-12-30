<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import LoaderIcon from '@lucide/svelte/icons/loader';
	import XIcon from '@lucide/svelte/icons/x';
	import { formatDuration } from './runs-view';
	import type { TasksText } from './text';
	import type { ToolUse } from './tools-used';

	let { uses, text }: { uses: ToolUse[]; text: TasksText } = $props();

	function iconOf(use: ToolUse) {
		if (use.runningCount > 0) return LoaderIcon;
		return use.failures.length === use.count ? XIcon : CheckIcon;
	}

	function reasonsOf(use: ToolUse): string[] {
		return [...new Set(use.failures.filter((failure) => failure !== ''))];
	}
</script>

<ul class="divide-y">
	{#each uses as use (use.toolName)}
		{@const StatusIcon = iconOf(use)}
		<li class="flex flex-col gap-1 py-2.5 text-sm">
			<div class="flex min-w-0 items-center gap-3">
				<StatusIcon aria-hidden="true" class="size-4 shrink-0 {StatusIcon === XIcon ? 'text-destructive' : 'text-muted-foreground'}" />
				<code class="min-w-0 flex-1 truncate">{use.toolName}</code>
				{#if use.failures.length > 0}
					<span class="shrink-0 text-xs text-destructive">{text.toolFailures.replace('{count}', use.failures.length.toLocaleString())}</span>
				{/if}
				<span class="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{text.timesValue.replace('{count}', use.count.toLocaleString())}</span>
				<span class="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{formatDuration(use.durationMS)}</span>
			</div>
			{#each reasonsOf(use) as reason (reason)}
				<p class="pl-7 text-xs break-words text-muted-foreground">{reason}</p>
			{/each}
		</li>
	{/each}
</ul>
