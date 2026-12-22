<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Sidebar from '$lib/components/ui/sidebar';
	import SquarePenIcon from '@lucide/svelte/icons/square-pen';

	let { label, disabled = false, onclick }: { label: string; disabled?: boolean; onclick: () => void } = $props();
</script>

<Sidebar.Header class="pt-3">
	<Button class="w-full min-w-8 justify-start gap-2 overflow-hidden border-0 px-2" {disabled} aria-label={label} {onclick}>
		<SquarePenIcon />
		<span
			class="transition-opacity delay-75 duration-200 ease-(--ease-out-strong) group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:delay-0 group-data-[collapsible=icon]:duration-100"
		>
			{label}
		</span>
	</Button>
</Sidebar.Header>
