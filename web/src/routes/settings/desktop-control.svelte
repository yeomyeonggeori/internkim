<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Switch } from '$lib/components/ui/switch';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import {
		desktopControlShell,
		guideToAccessibilityWhenNeeded,
		needsAccessibility,
		type DesktopControlPlugin,
		type DesktopControlState
	} from '$lib/native-shell/desktop-control';
	import { shellPlatform } from '$lib/native-shell/shell';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const fieldID = $props.id();

	let shell = $state<DesktopControlPlugin | null>(null);
	let allowance = $state<DesktopControlState>({ isAllowed: false, accessibility: null, runs: [] });
	let isSwitching = $state(false);
	let platform = $state('web');

	const isMissingAccessibility = $derived(needsAccessibility(allowance, platform));

	onMount(() => {
		let stopFollowing = () => {};
		let isDisposed = false;
		desktopControlShell().then(async (found) => {
			if (!found || isDisposed) return;
			shell = found;
			platform = shellPlatform();
			stopFollowing = await found.onChanged(() => void refresh());
			await refresh();
		}, () => toast.error(text.desktopControlFailed));
		return () => {
			isDisposed = true;
			stopFollowing();
		};
	});

	async function refresh() {
		if (!shell) return;
		allowance = await shell.state();
	}

	async function choose(wanted: boolean) {
		if (!shell) return;
		isSwitching = true;
		try {
			allowance = wanted ? await shell.allow(currentLocale.value) : await shell.disallow();
			if (wanted) await guideToAccessibilityWhenNeeded(shell, allowance, platform);
		} catch {
			toast.error(text.desktopControlFailed);
		} finally {
			isSwitching = false;
		}
	}

	async function openPermissionGuide() {
		if (!shell) return;
		const answer = await shell.openPermissionGuide();
		if ('refusal' in answer) toast.error(answer.refusal);
	}
</script>

<svelte:window onfocus={() => void refresh()} />

{#if shell}
	<SettingsBlock title={text.desktopControl} description={text.desktopControlDescription}>
		<SettingsRow title={text.desktopControlSwitch} labelFor="{fieldID}-desktop-control">
			{#snippet control()}
				<Switch
					id="{fieldID}-desktop-control"
					bind:checked={() => allowance.isAllowed, (wanted) => void choose(wanted)}
					disabled={isSwitching}
				/>
			{/snippet}
		</SettingsRow>
		{#if isMissingAccessibility}
			<SettingsRow title={text.desktopControlAccessibility} description={text.desktopControlNeedsAccessibility}>
				{#snippet control()}
					<Button variant="outline" onclick={openPermissionGuide}>{text.desktopControlGrantAccessibility}</Button>
				{/snippet}
			</SettingsRow>
		{/if}
	</SettingsBlock>
{/if}
