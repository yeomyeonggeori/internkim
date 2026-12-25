<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import { Switch } from '$lib/components/ui/switch';
	import { dataRoomText } from '$lib/data-room/text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let {
		description,
		isOn = $bindable(false),
		isDisabled = false
	}: { description: string; isOn?: boolean; isDisabled?: boolean } = $props();

	const text = createPageText(dataRoomText);
	const fieldID = $props.id();
</script>

<div class="flex items-center justify-between gap-4">
	<div class="grid min-w-0 gap-0.5">
		<Field.Label for="{fieldID}-channel">{text.circleChannel}</Field.Label>
		<p id="{fieldID}-channel-about" class="text-[13px] leading-4.5 text-muted-foreground">{description}</p>
	</div>
	<Switch id="{fieldID}-channel" aria-describedby="{fieldID}-channel-about" bind:checked={isOn} disabled={isDisabled} />
</div>
