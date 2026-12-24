<script lang="ts">
	import { Label } from '$lib/components/ui/label';
	import * as RadioGroup from '$lib/components/ui/radio-group';
	import type { Snippet } from 'svelte';

	let {
		value,
		title,
		description,
		disabled = false,
		control
	}: {
		value: string;
		title: string;
		description?: string;
		disabled?: boolean;
		control?: Snippet;
	} = $props();

	const choiceID = $props.id();
</script>

<div class="flex items-center">
	<Label for={choiceID} class="min-h-15 min-w-0 flex-1 cursor-pointer gap-3 px-4 py-3 break-keep">
		<RadioGroup.Item
			id={choiceID}
			{value}
			{disabled}
			aria-labelledby="{choiceID}-title"
			aria-describedby={description ? `${choiceID}-description` : undefined}
		/>
		<span class="grid min-w-0 gap-0.5">
			<span id="{choiceID}-title" class="leading-5">{title}</span>
			{#if description}<span id="{choiceID}-description" class="text-[13px] leading-4.5 font-normal text-pretty text-muted-foreground">{description}</span>{/if}
		</span>
	</Label>
	{#if control}<div class="flex flex-none items-center gap-2 pr-4">{@render control()}</div>{/if}
</div>
