<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';

	let { label, disabled = false, onclick }: { label: string; disabled?: boolean; onclick: () => void } = $props();
</script>

<Button class="w-full justify-start overflow-hidden border-0 px-2 group-data-[collapsible=icon]:w-8" {disabled} aria-label={label} {onclick}>
	<SquarePenIcon />
	<span
		class="transition-opacity delay-75 duration-200 ease-(--ease-out-strong) group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:delay-0 group-data-[collapsible=icon]:duration-100"
	>
		{label}
	</span>
</Button>
