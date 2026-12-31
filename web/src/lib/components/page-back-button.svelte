<script lang="ts">
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import type { PageTrail } from '$lib/components/page-back.svelte';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { Button } from '$lib/components/ui/button';
	import { cn } from '$lib/utils';

	type Props = { label: string; isIconOnly?: boolean; class?: string } & (
		| { href: string; trail?: undefined }
		| { href?: undefined; trail: PageTrail }
	);

	let { label, isIconOnly = false, class: className, href, trail }: Props = $props();

	const hiddenBesideBackCircle = 'max-sm:in-data-more-page:hidden';
</script>

{#if href || trail?.canGoBack}
	{#if isIconOnly}
		<TooltipIconButton {label} {href} variant="ghost" size="icon-sm" class={cn(hiddenBesideBackCircle, className)} onclick={trail?.goBack}>
			<ArrowLeftIcon />
		</TooltipIconButton>
	{:else}
		<Button {href} variant="ghost" size="sm" class={cn(hiddenBesideBackCircle, className)} onclick={trail?.goBack}>
			<ArrowLeftIcon data-icon="inline-start" />
			{label}
		</Button>
	{/if}
{/if}
