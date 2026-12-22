<script lang="ts">
	import { iconSwap } from '$lib/components/icon-swap';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { getFloatingAction } from '$lib/stores/floating-action.svelte';
	import { cn } from '$lib/utils';

	const floatingAction = getFloatingAction();
	const action = $derived(floatingAction.latest);
</script>

{#if action}
	<TooltipIconButton
		bind:ref={floatingAction.element}
		label={action.label}
		side="left"
		size="icon"
		data-shown={floatingAction.isShown || undefined}
		inert={!floatingAction.isShown}
		class={cn(
			"internkim-app-floating-action size-14 rounded-full shadow-lg transition-[opacity,scale,visibility,box-shadow] duration-200 ease-(--ease-out-strong) motion-reduce:transition-[opacity,visibility] hover:bg-primary hover:shadow-xl [&_svg:not([class*='size-'])]:size-5",
			action.isPhoneOnly && 'sm:hidden'
		)}
		{...action.attributes}
	>
		<span class="grid">
			{#key action.icon}
				<span class="col-start-1 row-start-1" transition:iconSwap><action.icon /></span>
			{/key}
		</span>
	</TooltipIconButton>
{/if}
