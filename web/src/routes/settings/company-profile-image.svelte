<script lang="ts">
	import CompanyAvatar from '$lib/components/company-avatar.svelte';
	import * as Card from '$lib/components/ui/card';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import {
		companyPictureFormats,
		companyPictureFormatsAsNamed,
		companyPictureMegabytes
	} from '$lib/company/company-picture';
	import {
		companyPictureOf,
		forgetCompanyProfileImage,
		refusalOfCompanyPicture,
		saveCompanyProfileImage
	} from '$lib/company/profile-image';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import { companyProfileImageRead } from './settings-reads';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const pressable =
		'rounded-md ring-offset-background transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50';

	const pictureReusableForMilliseconds = 50 * 60 * 1000;

	const remembered = companyProfileImageRead.value;
	const rememberedURL = remembered && Date.now() - remembered.readAt < pictureReusableForMilliseconds ? remembered.readableURL : undefined;

	const name = $derived(companyProfileImageRead.value?.name ?? '');
	let readableURL = $state(rememberedURL ?? '');
	let isBusy = $state(false);
	let loadError = $state('');
	let isNamePending = $state(remembered === undefined);
	let isPicturePending = $state(rememberedURL === undefined);
	let chooser = $state<HTMLInputElement | null>(null);

	onMount(async () => {
		const shown = readableURL;
		try {
			const loaded = await companyProfileImageRead.read();
			if (readableURL === shown && addressOf(loaded.readableURL) !== addressOf(shown)) readableURL = loaded.readableURL;
		} catch (failure) {
			loadError = userFacingFailure('the company picture could not be loaded', failure, { failed: text.companyPictureLoadFailed });
		} finally {
			isNamePending = false;
			isPicturePending = false;
		}
	});

	function addressOf(signedURL: string): string {
		return signedURL.split('?')[0];
	}

	function show(changedURL: string) {
		readableURL = changedURL;
		companyProfileImageRead.remember({ name, readableURL: changedURL, readAt: Date.now() });
	}

	async function choose(event: Event) {
		const chosen = (event.target as HTMLInputElement).files?.[0];
		if (chooser) chooser.value = '';
		if (!chosen) return;
		isBusy = true;
		try {
			const picture = await companyPictureOf(chosen);
			const tooBig = refusalOfCompanyPicture(picture);
			if (tooBig) {
				toast.error(
					text.companyPictureTooBigTemplate
						.replace('{megabytes}', String(companyPictureMegabytes))
						.replace('{size}', tooBig)
				);
				return;
			}
			show(await saveCompanyProfileImage(picture));
			toast.success(text.companyPictureSaved);
		} catch (failure) {
			toast.error(userFacingFailure('the company picture could not be saved', failure, { failed: text.companyPictureFailed }));
		} finally {
			isBusy = false;
		}
	}

	async function forget() {
		isBusy = true;
		try {
			await forgetCompanyProfileImage();
			show('');
			toast.success(text.companyPictureRemoved);
		} catch (failure) {
			toast.error(userFacingFailure('the company picture could not be removed', failure, { failed: text.companyPictureFailed }));
		} finally {
			isBusy = false;
		}
	}
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root>
	<Card.Content class="flex items-center gap-4">
		<input
			bind:this={chooser}
			type="file"
			accept={companyPictureFormats.join(',')}
			class="hidden"
			onchange={choose}
		/>
		{#if isPicturePending}
			<Skeleton aria-hidden="true" class="size-14 shrink-0" />
		{:else if readableURL}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger
					disabled={isBusy}
					class={pressable}
					aria-label={text.companyPicture}
				>
					<CompanyAvatar {name} image={readableURL} class="size-14" />
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="start">
					<DropdownMenu.Item onSelect={() => chooser?.click()}>{text.companyPictureChoose}</DropdownMenu.Item>
					<DropdownMenu.Item variant="destructive" onSelect={forget}>{text.companyPictureRemove}</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{:else}
			<button
				type="button"
				disabled={isBusy}
				onclick={() => chooser?.click()}
				class={pressable}
				aria-label={text.companyPicture}
			>
				<CompanyAvatar {name} class="size-14" />
			</button>
		{/if}
		<div class="grid gap-0.5">
			{#if isNamePending}
				<p role="status" aria-busy="true" aria-label={text.companyPicture} class="sr-only"></p>
				<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-28" /></div>
			{:else}
				<p class="text-sm font-medium">{name}</p>
			{/if}
			<p class="text-xs text-muted-foreground">{text.companyPictureHintTemplate
					.replace('{formats}', companyPictureFormatsAsNamed)
					.replace('{megabytes}', String(companyPictureMegabytes))}</p>
		</div>
	</Card.Content>
</Card.Root>
