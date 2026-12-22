<script lang="ts">
	import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils.js';
	import { mobileMenuRow } from './mobile-menu-row';
	import { getContext } from 'svelte';
	import { submenuCloserKey, type SubmenuCloser } from './submenu-closer';

	let {
		ref = $bindable(null),
		class: className,
		children,
		child,
		...restProps
	}: DropdownMenuPrimitive.SubContentProps = $props();

	const isMobile = new IsMobile();
	const submenu = getContext<SubmenuCloser | undefined>(submenuCloserKey);
	const text = createPageText(appShellText);
</script>

{#if isMobile.current}
	<DropdownMenuPrimitive.SubContentStatic
		bind:ref
		data-slot="dropdown-menu-sub-content"
		class={cn('animate-in fade-in-0 slide-in-from-right-4 flex flex-col duration-200 ease-(--ease-out-strong) outline-none', className, 'w-auto min-w-0 rounded-none p-0 shadow-none ring-0')}
		{...restProps}
	>
		<button
			type="button"
			class={cn('text-muted-foreground flex w-full items-center outline-none', mobileMenuRow)}
			onclick={() => submenu?.close()}
		>
			<ChevronLeftIcon />
			{text.back}
		</button>
		{@render children?.()}
	</DropdownMenuPrimitive.SubContentStatic>
{:else}
	<DropdownMenuPrimitive.SubContent
		bind:ref
		data-slot="dropdown-menu-sub-content"
		class={cn(
			'data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 ring-foreground/10 bg-popover text-popover-foreground w-auto min-w-[96px] rounded-md p-1 shadow-lg ring-1 duration-100',
			className
		)}
		{children}
		{child}
		{...restProps}
	/>
{/if}
