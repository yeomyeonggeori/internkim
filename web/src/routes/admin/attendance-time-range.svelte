<script lang="ts">
	import { Input } from '$lib/components/ui/input';
	import PendingControl from '../settings/pending-control.svelte';
	import type { AdminPageText } from './admin-types';

	type Props = {
		label: string;
		start: string;
		end: string;
		text: AdminPageText['workSettings'];
		disabled: boolean;
		isPending?: boolean;
		onStartChange: (time: string) => void;
		onEndChange: (time: string) => void;
	};

	let { label, start, end, text, disabled, isPending = false, onStartChange, onEndChange }: Props = $props();
</script>

<div class="flex w-full items-center gap-2">
	<PendingControl {isPending} line="w-12" class="min-w-0 flex-1">
		<Input type="time" aria-label="{label} {text.start}" bind:value={() => start, onStartChange} {disabled} />
	</PendingControl>
	<span aria-hidden="true" class="flex-none text-muted-foreground">–</span>
	<PendingControl {isPending} line="w-12" class="min-w-0 flex-1">
		<Input type="time" aria-label="{label} {text.end}" bind:value={() => end, onEndChange} {disabled} />
	</PendingControl>
</div>
