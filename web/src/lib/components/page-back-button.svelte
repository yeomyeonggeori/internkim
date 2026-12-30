<script lang="ts">
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import { inPageBack } from '$lib/components/page-back.svelte';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { Button } from '$lib/components/ui/button';
	import { cn } from '$lib/utils';

	type Props = { label: string; isIconOnly?: boolean; class?: string } & (
		| { href: string; goBack?: undefined }
		| { href?: undefined; goBack: () => void }
	);

	let { label, isIconOnly = false, class: className, href, goBack }: Props = $props();

	const hiddenBesideBackCircle = 'max-sm:in-data-more-page:hidden';

	$effect(() => {
		if (goBack) return inPageBack.register(goBack);
	});
</script>

{#if isIconOnly}
	<TooltipIconButton {label} {href} variant="ghost" size="icon-sm" class={cn(hiddenBesideBackCircle, className)} onclick={goBack}>
		<ArrowLeftIcon />
	</TooltipIconButton>
{:else}
	<Button {href} variant="ghost" size="sm" class={cn(hiddenBesideBackCircle, className)} onclick={goBack}>
		<ArrowLeftIcon data-icon="inline-start" />
		{label}
	</Button>
{/if}
