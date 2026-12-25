<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import PageNotice from '$lib/components/page-notice.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { changeOwnPicture, ownPictureFormats, PictureFormatRefused } from '$lib/profile/change-own-picture';
	import { saveOwnProfile, type OwnProfile } from '$lib/profile/own-profile';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import PendingControl from '../pending-control.svelte';
	import SettingsBlock from '../settings-block.svelte';
	import { ownProfileRead } from '../settings-reads';
	import SettingsRow from '../settings-row.svelte';
	import { myProfileText } from './text';

	const text = createPageText(myProfileText);
	const fieldID = $props.id();

	const remembered = ownProfileRead.value;
	let profile = $state<OwnProfile | null>(remembered ?? null);
	let phoneNumber = $state(remembered?.phoneNumber ?? '');
	let hireDate = $state(remembered?.hireDate ?? '');
	let isPending = $state(remembered === undefined);
	let isFresh = $state(false);
	let isSaving = $state(false);
	let loadError = $state('');
	let isChangingPicture = $state(false);
	let chooser = $state<HTMLInputElement | null>(null);

	const position = $derived([profile?.email, profile?.jobTitle, profile?.teamName].filter(Boolean).join(' · '));
	const isChanged = $derived(
		profile !== null && (phoneNumber.trim() !== profile.phoneNumber || hireDate !== profile.hireDate)
	);

	onMount(async () => {
		try {
			show(await ownProfileRead.read());
			isFresh = true;
		} catch (failure) {
			loadError = userFacingFailure('the own profile could not be loaded', failure, { failed: text.loadFailed });
		} finally {
			isPending = false;
		}
	});

	function show(loaded: OwnProfile) {
		profile = loaded;
		phoneNumber = loaded.phoneNumber;
		hireDate = loaded.hireDate;
	}

	function cancel() {
		if (profile) show(profile);
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (!profile) return;
		isSaving = true;
		try {
			const saved = await saveOwnProfile(profile.memberID, { phoneNumber: phoneNumber.trim(), hireDate });
			const changed = { ...profile, ...saved };
			ownProfileRead.remember(changed);
			show(changed);
			toast.success(text.saved);
		} catch (failure) {
			toast.error(userFacingFailure('the own profile could not be saved', failure, { failed: text.saveFailed }));
		} finally {
			isSaving = false;
		}
	}

	async function choosePicture(event: Event & { currentTarget: HTMLInputElement }) {
		const chosen = event.currentTarget.files?.[0];
		event.currentTarget.value = '';
		if (!chosen) return;
		isChangingPicture = true;
		try {
			await changeOwnPicture(chosen);
			toast.success(text.pictureChanged);
		} catch (failure) {
			if (failure instanceof PictureFormatRefused) toast.error(text.pictureFormatRefused);
			else toast.error(userFacingFailure('the own picture could not be changed', failure, { failed: text.pictureFailed }));
		} finally {
			isChangingPicture = false;
		}
	}
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<form onsubmit={save}>
	<SettingsBlock title={text.details}>
		<SettingsRow title={profile ? displayPersonName(profile.name) : text.name} description={position} {isPending}>
			{#snippet lead()}
				{#if isPending}
					<Skeleton aria-hidden="true" class="size-12 rounded-full" />
				{:else}
					<PersonAvatar name={profile?.name ?? ''} email={profile?.email ?? ''} memberID={profile?.memberID ?? ''} class="size-12" />
				{/if}
			{/snippet}
			{#snippet control()}
				<input
					bind:this={chooser}
					type="file"
					accept={ownPictureFormats.join(',')}
					class="hidden"
					aria-label={text.pictureChoose}
					onchange={choosePicture}
				/>
				<Button type="button" variant="outline" disabled={!profile || isChangingPicture} onclick={() => chooser?.click()}>
					{text.pictureChoose}
				</Button>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.phoneNumber} labelFor="phone-{fieldID}" isField>
			{#snippet control()}
				<PendingControl {isPending} line="w-28" class="w-full">
					<Input id="phone-{fieldID}" type="tel" autocomplete="tel" bind:value={phoneNumber} disabled={!isFresh || isSaving} />
				</PendingControl>
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.startDate} labelFor="start-date-{fieldID}" isField>
			{#snippet control()}
				<PendingControl {isPending} class="w-full">
					<Input id="start-date-{fieldID}" type="date" bind:value={hireDate} disabled={!isFresh || isSaving} />
				</PendingControl>
			{/snippet}
		</SettingsRow>
		{#snippet footer()}
			<Button type="button" variant="outline" disabled={!isChanged || isSaving} onclick={cancel}>{text.cancel}</Button>
			<Button type="submit" disabled={!isChanged || isSaving}>{text.save}</Button>
		{/snippet}
	</SettingsBlock>
</form>
