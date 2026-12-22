<script lang="ts">
	import { getFloatingAction, type FloatingAction, type FloatingActionAttributes } from '$lib/stores/floating-action.svelte';
	import { onMount, type Component } from 'svelte';

	type Props = FloatingActionAttributes & {
		label: string;
		icon: Component;
		isPhoneOnly?: boolean;
		ref?: HTMLElement | null;
	};

	let { label, icon, isPhoneOnly = false, ref = $bindable(null), ...attributes }: Props = $props();

	const floatingAction = getFloatingAction();
	const action: FloatingAction = {
		get label() {
			return label;
		},
		get icon() {
			return icon;
		},
		get isPhoneOnly() {
			return isPhoneOnly;
		},
		get attributes() {
			return { ...attributes };
		}
	};

	floatingAction.declare(action);
	onMount(() => () => floatingAction.withdraw(action));

	$effect(() => {
		ref = floatingAction.element;
	});
</script>
