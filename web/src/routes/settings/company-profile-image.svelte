<script lang="ts">
	import CompanyAvatar from '$lib/components/company-avatar.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { companyPictureFormats } from '$lib/company/company-picture';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { CompanyPictureState } from './company-picture-state.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const picture = new CompanyPictureState(text);
	const isLocked = $derived(picture.isPicturePending || picture.isBusy);
	let chooser = $state<HTMLInputElement | null>(null);

	function choosePicture(event: Event & { currentTarget: HTMLInputElement }): void {
		const chosen = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (chosen) void picture.change(chosen);
	}

	onMount(() => void picture.load());
</script>

{#if picture.loadError}<PageNotice icon={TriangleAlertIcon} title={picture.loadError} />{/if}

<SettingsRow title={picture.name || text.companyPicture} description={text.companyPictureHint} isPending={picture.isNamePending}>
	{#snippet lead()}
		{#if picture.isPicturePending}
			<Skeleton aria-hidden="true" class="size-12 rounded-xl" />
		{:else}
			<CompanyAvatar name={picture.name} image={picture.readableURL} class="size-12 rounded-xl" />
		{/if}
	{/snippet}
	{#snippet control()}
		<input
			bind:this={chooser}
			type="file"
			accept={companyPictureFormats.join(',')}
			class="hidden"
			aria-label={text.companyPictureChoose}
			onchange={choosePicture}
		/>
		<Button variant="ghost" disabled={isLocked || picture.readableURL === ''} onclick={() => void picture.remove()}>
			{text.companyPictureRemove}
		</Button>
		<Button variant="outline" disabled={isLocked} onclick={() => chooser?.click()}>{text.companyPictureChoose}</Button>
	{/snippet}
</SettingsRow>
