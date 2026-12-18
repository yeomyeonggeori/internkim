<script lang="ts" module>
	import type { Size } from '$lib/components/button.svelte';

	export type LightSwitchLabels = {
		theme: string;
		light: string;
		dark: string;
		system: string;
	};

	export type LightSwitchProps = {
		variant?: 'outline' | 'ghost';
		size?: Size;
		align?: 'start' | 'center' | 'end';
		labels?: LightSwitchLabels;
	};

	const defaultLabels: LightSwitchLabels = {
		theme: 'Change theme',
		light: 'Light',
		dark: 'Dark',
		system: 'System'
	};
</script>

<script lang="ts">
	import SunIcon from '@lucide/svelte/icons/sun';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import { setMode, userPrefersMode } from 'mode-watcher';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { buttonVariants } from '$lib/components/ui/button';
	import { sizeMap } from '$lib/components/button.svelte';

	let { variant = 'outline', size = 'default', align = 'end', labels = defaultLabels }: LightSwitchProps = $props();

	type Mode = Parameters<typeof setMode>[0];

	const options = $derived<{ mode: Mode; label: string }[]>([
		{ mode: 'light', label: labels.light },
		{ mode: 'dark', label: labels.dark },
		{ mode: 'system', label: labels.system }
	]);

	function selectMode(value: string) {
		const option = options.find((candidate) => candidate.mode === value);
		if (option) setMode(option.mode);
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger class={buttonVariants({ variant, size: sizeMap[size].icon })} aria-label={labels.theme}>
		<SunIcon class="scale-100 rotate-0 !transition-all dark:scale-0 dark:-rotate-90" />
		<MoonIcon class="absolute scale-0 rotate-90 !transition-all dark:scale-100 dark:rotate-0" />
		<span class="sr-only">{labels.theme}</span>
	</DropdownMenu.Trigger>
	<DropdownMenu.Content {align}>
		<DropdownMenu.RadioGroup value={userPrefersMode.current} onValueChange={selectMode}>
			{#each options as option (option.mode)}
				<DropdownMenu.RadioItem value={option.mode}>{option.label}</DropdownMenu.RadioItem>
			{/each}
		</DropdownMenu.RadioGroup>
	</DropdownMenu.Content>
</DropdownMenu.Root>
