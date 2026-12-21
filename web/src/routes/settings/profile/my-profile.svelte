<script lang="ts">
	import { SignOutIcon } from '$lib/session-icons';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import * as Item from '$lib/components/ui/item';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { changeOwnPicture, ownPictureFormats, PictureFormatRefused } from '$lib/profile/change-own-picture';
	import { deleteOwnAccount } from '$lib/profile/delete-own-account';
	import { saveOwnProfile, type OwnProfile } from '$lib/profile/own-profile';
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { toast } from 'svelte-sonner';
	import PendingControl from '../pending-control.svelte';
	import { ownProfileRead } from '../settings-reads';
	import { myProfileText } from './text';

	const text = createPageText(myProfileText);
	const shellText = createPageText(appShellText);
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

	const position = $derived([profile?.jobTitle, profile?.teamName].filter(Boolean).join(' · '));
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

	function requestLogOut() {
		confirmDelete({
			title: shellText.logOutConfirmTitle,
			description: shellText.logOutConfirmDescription,
			confirm: { text: shellText.logOut },
			cancel: { text: shellText.cancel },
			onConfirm: appNavigation.logOut
		});
	}

	function requestAccountDeletion(email: string) {
		confirmDelete({
			title: text.accountDeleteTitle,
			description: text.accountDeleteDescription,
			input: { confirmationText: email, placeholder: email },
			confirm: { text: text.accountDelete },
			cancel: { text: shellText.cancel },
			onConfirm: deleteAccount
		});
	}

	async function deleteAccount(): Promise<void> {
		try {
			const deletion = await deleteOwnAccount();
			if (deletion === 'lastMember') {
				toast.error(text.accountDeleteLastMember, { description: text.accountDeleteLastMemberDescription });
				return;
			}
			if (deletion === 'lastAdministrator') {
				toast.error(text.accountDeleteLastAdministrator, { description: text.accountDeleteLastAdministratorDescription });
				return;
			}
			await appNavigation.logOut();
		} catch (failure) {
			toast.error(userFacingFailure('the own account could not be deleted', failure, { failed: text.accountDeleteFailed }));
		}
	}
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root>
	<Card.Content>
		<form onsubmit={save}>
			<Field.Group>
				<Item.Root class="p-0">
					<Item.Media>
						{#if isPending}
							<Skeleton aria-hidden="true" class="size-16 rounded-full" />
						{:else}
							<PersonAvatar
								name={profile?.name ?? ''}
								email={profile?.email ?? ''}
								memberID={profile?.memberID ?? ''}
								class="size-16"
							/>
						{/if}
					</Item.Media>
					<Item.Content>
						{#if isPending}
							<p role="status" aria-busy="true" aria-label={text.name} class="sr-only"></p>
							<div aria-hidden="true" class="flex h-4.75 items-center"><Skeleton class="h-3.5 w-20" /></div>
							<div aria-hidden="true" class="flex h-5.25 items-center"><Skeleton class="h-3.5 w-44 max-w-full" /></div>
							<div aria-hidden="true" class="flex h-5.25 items-center"><Skeleton class="h-3.5 w-32" /></div>
						{:else}
							<Item.Title>{displayPersonName(profile?.name ?? '')}</Item.Title>
							<Item.Description>{profile?.email ?? ''}</Item.Description>
							{#if position}
								<Item.Description>{position}</Item.Description>
							{/if}
						{/if}
					</Item.Content>
					<Item.Actions>
						<input
							bind:this={chooser}
							type="file"
							accept={ownPictureFormats.join(',')}
							class="hidden"
							aria-label={text.pictureChoose}
							onchange={choosePicture}
						/>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={!profile || isChangingPicture}
							onclick={() => chooser?.click()}
						>
							{text.pictureChoose}
						</Button>
					</Item.Actions>
				</Item.Root>
				<Field.Separator />
				<div class="grid gap-4 sm:grid-cols-2">
					<Field.Field>
						<Field.Label for="name-{fieldID}">{text.name}</Field.Label>
						<PendingControl {isPending} line="w-16">
							<Input id="name-{fieldID}" value={displayPersonName(profile?.name ?? '')} disabled />
						</PendingControl>
					</Field.Field>
					<Field.Field>
						<Field.Label for="phone-{fieldID}">{text.phoneNumber}</Field.Label>
						<PendingControl {isPending} line="w-28">
							<Input
								id="phone-{fieldID}"
								type="tel"
								autocomplete="tel"
								bind:value={phoneNumber}
								disabled={!isFresh || isSaving}
							/>
						</PendingControl>
					</Field.Field>
					<Field.Field class="sm:col-span-2">
						<Field.Label for="start-date-{fieldID}">{text.startDate}</Field.Label>
						<PendingControl {isPending}>
							<Input id="start-date-{fieldID}" type="date" bind:value={hireDate} disabled={!isFresh || isSaving} />
						</PendingControl>
					</Field.Field>
				</div>
				<div class="flex justify-end gap-2">
					<Button type="submit" disabled={!isChanged || isSaving}>{text.save}</Button>
					<Button type="button" variant="outline" disabled={!isChanged || isSaving} onclick={cancel}>
						{text.cancel}
					</Button>
				</div>
			</Field.Group>
		</form>
	</Card.Content>
</Card.Root>

<div class="flex flex-col items-end gap-2">
	<Button type="button" variant="destructive" onclick={requestLogOut}><SignOutIcon />{text.logOut}</Button>
	{#if profile}
		{@const email = profile.email}
		<Button type="button" variant="ghost" class="text-destructive" onclick={() => requestAccountDeletion(email)}>
			{text.accountDelete}
		</Button>
	{/if}
</div>
