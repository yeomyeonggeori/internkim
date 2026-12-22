<script lang="ts">
	import { DropdownMenu as DropdownMenuPrimitive } from 'bits-ui';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { setContext } from 'svelte';
	import { submenuCloserKey, type SubmenuCloser } from './submenu-closer';

	let { open = $bindable(false), ...restProps }: DropdownMenuPrimitive.SubProps = $props();

	const isMobile = new IsMobile();

	setContext<SubmenuCloser>(submenuCloserKey, {
		close: () => {
			open = false;
		}
	});

	function changeOpen(isOpen: boolean): void {
		if (!isOpen && isMobile.current) return;
		open = isOpen;
	}
</script>

<DropdownMenuPrimitive.Sub bind:open={() => open, changeOpen} {...restProps} />
