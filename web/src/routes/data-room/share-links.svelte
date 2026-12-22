<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { z } from 'zod';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Empty from '$lib/components/ui/empty';
	import * as Select from '$lib/components/ui/select';
	import * as Field from '$lib/components/ui/field';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { invokeTool } from '$lib/public-api-call';
	import { dataRoomLinkLifetimeHours, dataRoomLinkCreatedSchema } from '$lib/data-room/links';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { dataRoomSharingText } from '$lib/data-room/sharing-text';
	import { dataRoomText } from '$lib/data-room/text';
	import type { DataRoomCategory } from '$lib/data-room/model';
	import { circleLabel, readableCategoryNames, shareableCircleItems } from './circle-items';
	import { dataRoomCirclesRead, dataRoomLinksRead } from './data-room-sharing';
	import { page } from '$app/state';
	import { companySlugOf } from '$lib/company-path';
	import { CopyButton } from '$lib/components/ui/copy-button';

	type Props = {
		categories: DataRoomCategory[];
		publicFieldCount: number;
		publicDocumentCount: number;
		disabled?: boolean;
	};

	let { categories, publicFieldCount, publicDocumentCount, disabled = false }: Props = $props();
	const text = createPageText(dataRoomSharingText);
	const browserText = createPageText(dataRoomText);
	const fieldID = $props.id();
	let isOpen = $state(false);
	let isBusy = $state(false);
	let label = $state('');
	let circleID = $state('investor');
	let lifetimeHours = $state('72');
	let canDownload = $state(false);
	let createdLink = $state<z.infer<typeof dataRoomLinkCreatedSchema> | null>(null);
	let errorMessage = $state('');
	let isCopied = $state(false);
	const sharing = $derived(dataRoomLinksRead.value);
	const isAwaitingLinks = $derived(!sharing && !errorMessage);
	const isAwaitingCircleNames = $derived(!dataRoomCirclesRead.value && !errorMessage);
	const isAwaitingCircles = $derived(isAwaitingLinks || isAwaitingCircleNames);
	const circles = $derived(dataRoomCirclesRead.value ?? []);
	const links = $derived(sharing?.links ?? []);
	const shareableCircleIDs = $derived(sharing?.shareableCircleIDs ?? []);
	const downloadableCircleIDs = $derived(sharing?.downloadableCircleIDs ?? []);
	const circleItems = $derived(shareableCircleItems(circles, shareableCircleIDs, currentLocale.value));
	const lifetimeItems = $derived(
		dataRoomLinkLifetimeHours.map((hours) => ({
			value: String(hours),
			label: hours < 24 ? `${hours} ${text.hours}` : `${hours / 24} ${text.days}`
		}))
	);
	const publicPageURL = $derived(
		typeof window === 'undefined' ? '' : `${window.location.origin}/${companySlugOf(page.url.pathname)}/room`
	);
	const publicSummary = $derived(
		text.publicSummary.replace('{fields}', String(publicFieldCount)).replace('{documents}', String(publicDocumentCount))
	);
	const shareURL = $derived(
		createdLink && typeof window !== 'undefined'
			? `${window.location.origin}/share/links/${createdLink.linkID}`
			: ''
	);

	function chooseShareableCircle() {
		if (sharing && !shareableCircleIDs.includes(circleID)) circleID = shareableCircleIDs[0] ?? '';
	}

	async function open() {
		isOpen = true;
		errorMessage = '';
		chooseShareableCircle();
		try {
			await Promise.all([dataRoomLinksRead.refresh().then(chooseShareableCircle), dataRoomCirclesRead.refresh()]);
		} catch (error) {
			errorMessage = userFacingFailure('Loading the sharing settings failed', error, { failed: text.failure });
		}
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		isBusy = true;
		errorMessage = '';
		isCopied = false;
		createdLink = null;
		try {
			createdLink = dataRoomLinkCreatedSchema.parse(
				await invokeTool('dataroom_link_add', {
					label,
					circleID,
					lifetimeHours: Number(lifetimeHours),
					canDownload: canDownload && downloadableCircleIDs.includes(circleID)
				})
			);
			await dataRoomLinksRead.refresh();
		} catch (error) {
			errorMessage = userFacingFailure('Creating the share link failed', error, { failed: text.failure });
		} finally {
			isBusy = false;
		}
	}

	async function revoke(linkID: string) {
		isBusy = true;
		errorMessage = '';
		try {
			await invokeTool('dataroom_link_delete', { linkID });
			if (createdLink?.linkID === linkID) createdLink = null;
			await Promise.all([dataRoomLinksRead.refresh(), dataRoomCirclesRead.refresh()]);
		} catch (error) {
			errorMessage = userFacingFailure('Revoking the share link failed', error, { failed: text.failure });
		} finally {
			isBusy = false;
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(shareURL);
			isCopied = true;
		} catch (error) {
			errorMessage = userFacingFailure('Copying the share link failed', error, { failed: text.failure });
		}
	}
</script>

<Button size="sm" {disabled} onclick={open}>{browserText.share}</Button>
<Dialog.Root
	bind:open={isOpen}
	onOpenChange={(open) => {
		if (!open) {
			createdLink = null;
			isCopied = false;
		}
	}}
>
	<Dialog.Content class="max-h-[85vh] overflow-auto sm:max-w-xl"
		><Dialog.Header
			><Dialog.Title>{text.title}</Dialog.Title></Dialog.Header
		>
		<section class="grid gap-3 border-b pb-4" aria-label={text.publicPage}>
			<div class="grid gap-1">
				<h2 class="text-sm font-semibold">{text.publicPage}</h2>
				<p class="text-xs text-muted-foreground">{text.publicPageDescription}</p>
			</div>
			<div class="flex gap-2">
				<Input aria-label={text.publicPage} readonly value={publicPageURL} />
				<CopyButton text={publicPageURL} variant="outline" />
				<Button variant="outline" href={publicPageURL} target="_blank" rel="noopener">{text.openPublicPage}</Button>
			</div>
			<p class="text-xs text-muted-foreground tabular-nums">{publicSummary}</p>
		</section>
		<div class="grid gap-1">
			<h2 class="text-sm font-semibold">{text.peopleTitle}</h2>
			<p class="text-xs text-muted-foreground">{text.description}</p>
		</div>
		{#if circleItems.length || isAwaitingCircles}<form onsubmit={create} class="grid gap-4">
				<Field.Group>
					<Field.Field
						><Field.Label for="{fieldID}-label">{text.label}</Field.Label><Input
							id="{fieldID}-label"
							required
							maxlength={120}
							bind:value={label}
							disabled={isBusy}
						/></Field.Field
					>
					<Field.Field
						><Field.Label for="{fieldID}-circle">{text.circle}</Field.Label><Select.Root
							type="single"
							items={circleItems}
							bind:value={circleID}
							disabled={isBusy || isAwaitingCircles}
							><Select.Trigger id="{fieldID}-circle" aria-busy={isAwaitingCircles}
								>{#if isAwaitingCircles}<Skeleton aria-hidden="true" class="h-4 w-24" />{:else}{circleItems.find((item) => item.value === circleID)?.label}{/if}</Select.Trigger
							><Select.Content
								><Select.Group
									>{#each circleItems as item (item.value)}<Select.Item
											value={item.value}
											label={item.label}>{item.label}</Select.Item
										>{/each}</Select.Group
								></Select.Content
							></Select.Root
						><Field.Description class="min-h-[1lh]"
							>{readableCategoryNames(
								circles.find((circle) => circle.id === circleID),
								categories,
								currentLocale.value
							)}</Field.Description
						></Field.Field
					>
					<Field.Field
						><Field.Label for="{fieldID}-lifetime">{text.lifetime}</Field.Label><Select.Root
							type="single"
							items={lifetimeItems}
							bind:value={lifetimeHours}
							disabled={isBusy}
							><Select.Trigger id="{fieldID}-lifetime"
								>{lifetimeItems.find((item) => item.value === lifetimeHours)?.label}</Select.Trigger
							><Select.Content
								><Select.Group
									>{#each lifetimeItems as item (item.value)}<Select.Item
											value={item.value}
											label={item.label}>{item.label}</Select.Item
										>{/each}</Select.Group
								></Select.Content
							></Select.Root
						></Field.Field
					>
				</Field.Group>
				<div class="flex items-center gap-2">
					<Checkbox id="{fieldID}-download" checked={canDownload && downloadableCircleIDs.includes(circleID)} onCheckedChange={(checked) => canDownload = checked === true} disabled={isBusy || !downloadableCircleIDs.includes(circleID)} /><label
						for="{fieldID}-download"
						class="text-sm">{text.download}</label
					>
				</div>
				<p class="text-xs text-muted-foreground">{text.live}</p>
				<Button type="submit" disabled={isBusy || isAwaitingCircles}
					>{#if isBusy}<Spinner />{/if}{text.create}</Button
				>
			</form>{:else if !errorMessage}<p class="text-sm text-muted-foreground">{text.noCircles}</p>{/if}
		{#if createdLink}<section class="grid gap-3 rounded-lg border p-4" aria-label={text.code}>
				<p class="text-sm text-muted-foreground">{text.codeOnce}</p>
				<div class="flex gap-2">
					<Input aria-label={text.copy} readonly value={shareURL} /><Button
						variant="outline"
						onclick={copy}>{isCopied ? text.copied : text.copy}</Button
					>
				</div>
				<p class="font-mono text-2xl tracking-[0.25em] select-all">{createdLink.accessCode}</p>
			</section>{/if}
		{#if errorMessage}<p role="alert" class="text-sm text-destructive">{errorMessage}</p>{/if}
		<section class="grid gap-3 border-t pt-4">
			<h2 class="text-sm font-semibold">{text.links}</h2>
			<p class="text-xs text-muted-foreground">{text.revokedDescription}</p>
			{#each links as link (link.id)}<div class="flex items-center justify-between gap-3 text-sm">
					<div class="min-w-0">
						<p class="truncate font-medium">{link.label}</p>
						<div class="flex items-center gap-1 text-xs text-muted-foreground">
							{#if isAwaitingCircleNames}<Skeleton aria-hidden="true" class="h-3 w-12" />{:else}{circleLabel(circles, link.circleID, currentLocale.value)}{/if} · {link.revokedAt
								? text.revoked
								: Date.parse(link.expiresAt) <= Date.now()
									? text.expired
									: `${text.expires}: ${new Date(link.expiresAt).toLocaleString(currentLocale.value)}`}
						</div>
					</div>
					{#if !link.revokedAt && Date.parse(link.expiresAt) > Date.now()}<Button
							variant="outline"
							size="sm"
							disabled={isBusy}
							onclick={() => revoke(link.id)}>{text.revoke}</Button
						>{/if}
				</div>{:else}{#if sharing && !errorMessage}<Empty.Root class="p-3"><Empty.Header><Empty.Title>{text.noLinks}</Empty.Title></Empty.Header></Empty.Root>{/if}{/each}
			{#if isAwaitingLinks}<div role="status" aria-label={text.links} aria-busy="true" class="flex h-11 items-center"><Skeleton aria-hidden="true" class="h-4 w-3/5" /></div>{/if}
		</section>
	</Dialog.Content>
</Dialog.Root>
