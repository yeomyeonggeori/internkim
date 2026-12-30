<script lang="ts">
	import SideSheet from '$lib/components/side-sheet.svelte';
	import * as Empty from '$lib/components/ui/empty';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import FilterCombobox from '$lib/components/filter-combobox.svelte';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import * as Sheet from '$lib/components/ui/sheet';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import PageBar from '$lib/components/page-bar.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import NetworkIcon from '@lucide/svelte/icons/network';
	import { breadcrumbMeta } from '$lib/stores/breadcrumb-meta.svelte';
	import { onMount } from 'svelte';
	import { adminText } from '../admin/text';
	import OrganizationAddOrganizationDialog from './organization-add-organization-dialog.svelte';
	import { OrganizationDirectoryController } from './organization-directory-controller.svelte';
	import { unassignedGroupID } from './organization-directory-model';
	import OrganizationLoadingSkeleton from './organization-loading-skeleton.svelte';
	import OrganizationInviteDialog from './organization-invite-dialog.svelte';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import OrganizationOrganizationTree from './organization-tree.svelte';
	import OrganizationPeopleLayer from './organization-people-layer.svelte';
	import OrganizationDiscardEditsDialog from './organization-discard-edits-dialog.svelte';
	import OrganizationDeleteOrganizationDialog from './organization-delete-organization-dialog.svelte';
	import OrganizationPersonDetailPanel from './organization-person-detail-panel.svelte';
	import { organizationDirectoryText } from './text';

	let { data } = $props();
	const text = createPageText(organizationDirectoryText);
	const adminPageText = createPageText(adminText);
	const adminBaseURL = '/admin/api';
	const detailSheetViewport = new IsMobile(1024);
	let orgContainerWidth = $state(0);
	let isCompactOrg = $derived(orgContainerWidth > 0 ? orgContainerWidth < 960 : detailSheetViewport.current);
	const controller = new OrganizationDirectoryController(adminBaseURL, text, adminPageText, () => currentLocale.value, page.data.workspaceScope ?? '');

	const isAwaitingTeams = $derived(!controller.hasTeams && !controller.loadErrorMessage);
	const orderedRecords = $derived([
		...controller.records.filter((record) => controller.isOwnRecord(record)),
		...controller.records.filter((record) => !controller.isOwnRecord(record))
	]);
	const personOptions = $derived([
		{ value: '', label: text.allEmployees, keywords: [], jobTitle: '', email: '', seed: '' },
		...orderedRecords.map((record) => ({
			value: record.name || record.email,
			label: displayPersonName(record.name || record.email),
			keywords: [record.name || '', displayPersonName(record.name || ''), record.jobTitle ?? ''].filter(Boolean),
			jobTitle: record.jobTitle ?? '',
			email: record.email,
			seed: record.memberID
		}))
	]);
	const organizationOptions = $derived([
		{ value: '', label: text.allOrganizations },
		...controller.options.groups.map((group) => ({ value: group.id, label: group.name })),
		...(controller.options.hasUnassigned ? [{ value: unassignedGroupID, label: text.unassignedTeam }] : [])
	]);
	let isDetailSheetOpen = $state(false);
	let isOrganizationSheetOpen = $state(false);
	let isInviteOpen = $state(false);

	$effect(() => {
		if (!controller.canManage) return;
		if (page.url.searchParams.get('invite') !== '1') return;
		isInviteOpen = true;
		const nextURL = new URL(page.url);
		nextURL.searchParams.delete('invite');
		void goto(nextURL.pathname + nextURL.search + nextURL.hash, { replaceState: true, noScroll: true, keepFocus: true });
	});

	$effect(() => {
		isDetailSheetOpen = Boolean(controller.selectedRecord) && !controller.isConfirmingDiscard;
	});

	$effect(() => {
		breadcrumbMeta.value = controller.groupID ? controller.selectedOrganizationName : '';
		breadcrumbMeta.clear = () => controller.selectGroup('');
		return () => {
			breadcrumbMeta.value = '';
			breadcrumbMeta.clear = undefined;
		};
	});

	onMount(() => {
		void controller.load();
		if (data.peopleRead) void controller.showPeopleBeforeTeams(data.peopleRead);
		return () => controller.dispose();
	});

	function handleDetailSheetOpenChange(nextOpen: boolean): void {
		if (nextOpen) return;
		controller.clearSelection();
	}

	function selectOrganization(organizationID: string): void {
		controller.selectGroup(organizationID);
		if (isCompactOrg) isOrganizationSheetOpen = false;
	}
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

<main bind:clientWidth={orgContainerWidth} class="@container/org h-full min-h-0 w-full flex-1 overflow-hidden bg-background text-foreground">
	<div class="grid h-full min-h-0">
		<section class="min-h-0 overflow-hidden">
			<div class="grid h-full min-h-0 @[960px]/org:grid-cols-[270px_minmax(0,1fr)]" data-testid="organization-board">
				<div class="hidden min-h-0 @[960px]/org:block">
					<OrganizationOrganizationTree
						tree={controller.organizationTree}
						canManage={controller.canManageTeams}
						isEditing={controller.organizationEdit.isEditing}
						isSaving={controller.isSavingGroups}
						{isAwaitingTeams}
						{text}
						onSelect={selectOrganization}
						onAddOrganization={() => (controller.isAddingGroup = true)}
						onBeginEdit={() => controller.beginOrganizationEdit()}
						onCancelEdit={() => controller.cancelOrganizationEdit()}
						onSaveEdit={() => controller.saveOrganizationEdit()}
						onMove={(groupID, insertionIndex, depth) => controller.moveOrganization(groupID, insertionIndex, depth)}
						onDelete={(groupID) => controller.organizationEdit.requestDelete(groupID)}
					/>
				</div>

				<div class="grid min-h-0 min-w-0 grid-cols-1">
					<div class="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
						<PageBar>
							<div data-page-header="inset" class="flex min-w-0 items-center gap-2 px-4 py-3 sm:px-6">
								{#if controller.canManage}
									<Button type="button" size="icon" variant="outline" aria-label={text.inviteMember} onclick={() => (isInviteOpen = true)}>
										<UserPlusIcon />
									</Button>
								{/if}
								<Button type="button" size="icon" variant="outline" class="@[960px]/org:hidden" aria-label={text.openOrganizations} onclick={() => (isOrganizationSheetOpen = true)}>
									<NetworkIcon />
								</Button>
								<FilterCombobox
									value={controller.groupID || ''}
									onSelect={(groupID) => controller.selectGroup(groupID)}
									options={organizationOptions}
									label={text.selectOrganization}
									searchPlaceholder={text.organization}
									disabled={!controller.hasTeams}
									class="min-w-0 flex-1 @max-[639px]/org:hidden @[640px]/org:ml-auto @[640px]/org:w-52 @[640px]/org:flex-none"
								>
								</FilterCombobox>
								<FilterCombobox
									bind:value={controller.query}
									options={personOptions}
									label={text.selectEmployee}
									searchPlaceholder={text.searchPlaceholder}
									disabled={controller.isLoading}
									class="order-first w-full min-w-0 @max-[639px]/org:w-auto @max-[639px]/org:flex-1 @[640px]/org:order-none @[640px]/org:w-72 @[640px]/org:flex-none"
								>
									{#snippet selectedContent(option)}
										<PersonAvatar
											name={option.label}
											email={option.email}
											seed={option.seed}
											class="size-5 shrink-0"
										/>
										<span class="truncate">{option.label}</span>
									{/snippet}
									{#snippet optionContent(option)}
										{#if option.value}
											<PersonAvatar
												name={option.label}
												email={option.email}
												seed={option.seed}
												class="size-6"
											/>
										{/if}
										<span class="grid min-w-0">
											<span class="truncate">{option.label}</span>
											{#if option.jobTitle}
												<span class="text-muted-foreground truncate text-xs">{option.jobTitle}</span>
											{/if}
										</span>
									{/snippet}
								</FilterCombobox>
							</div>
						</PageBar>
						<PageScroll class="px-4 sm:px-6" data-testid="organization-list-scroll">
							{#if controller.loadErrorMessage}
								<PageNotice icon={TriangleAlertIcon} title={controller.loadErrorMessage} action={{ run: () => controller.loadDirectory() }} />
							{/if}
							{#if controller.errorMessage}
								<p role="alert" class="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{controller.errorMessage}</p>
							{/if}
							{#if controller.isLoading}
								<OrganizationLoadingSkeleton label={text.title} organizationName={text.allOrganizations} />
							{:else if controller.organizationSections.every((section) => section.records.length === 0) && !controller.loadErrorMessage}
								<Empty.Root>
									<Empty.Header><Empty.Title>{controller.query.trim() || controller.groupID ? text.noMatches : text.empty}</Empty.Title></Empty.Header>
									{#if controller.query.trim() || controller.groupID}
										<Empty.Content><Button variant="outline" size="sm" onclick={() => { controller.query = ''; controller.selectGroup(''); }}>{text.resetFilters}</Button></Empty.Content>
									{/if}
								</Empty.Root>
							{:else}
								{#if isAwaitingTeams}<span role="status" aria-busy="true" class="sr-only">{text.title}</span>{/if}
								<OrganizationPeopleLayer
									sections={controller.organizationSections}
									selectedUserID={controller.selectedUserID}
									hidesEmptySections={Boolean(controller.query.trim())}
									{text}
									selectRecord={controller.hasTeams ? (record) => controller.selectRecord(record) : undefined}
								/>
							{/if}
						</PageScroll>
					</div>

				</div>
			</div>
		</section>
	</div>

	<Sheet.Root bind:open={isOrganizationSheetOpen}>
		<SideSheet title={text.openOrganizations} description={text.allOrganizations} class="w-[min(20rem,90vw)] lg:hidden">
			<OrganizationOrganizationTree
				tree={controller.organizationTree}
				canManage={controller.canManageTeams}
				isEditing={controller.organizationEdit.isEditing}
				isSaving={controller.isSavingGroups}
				{isAwaitingTeams}
				{text}
				onSelect={selectOrganization}
				onAddOrganization={() => (controller.isAddingGroup = true)}
				onBeginEdit={() => controller.beginOrganizationEdit()}
				onCancelEdit={() => controller.cancelOrganizationEdit()}
				onSaveEdit={() => controller.saveOrganizationEdit()}
				onMove={(groupID, insertionIndex, depth) => controller.moveOrganization(groupID, insertionIndex, depth)}
				onDelete={(groupID) => controller.organizationEdit.requestDelete(groupID)}
			/>
		</SideSheet>
	</Sheet.Root>

	{#if controller.selectedRecord}
		<Sheet.Root bind:open={isDetailSheetOpen} onOpenChange={handleDetailSheetOpenChange}>
			<Sheet.Content
				side="right"
				class="grid w-[min(26rem,92vw)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0"
				closeLabel={text.closeDetail}
				data-testid="organization-detail-sheet"
			>
				<Sheet.Header class="border-b px-6 py-4">
					<Sheet.Title>{text.personDetail}</Sheet.Title>
					<Sheet.Description class="sr-only">{controller.selectedRecord.name || controller.selectedRecord.email}</Sheet.Description>
				</Sheet.Header>
				<OrganizationPersonDetailPanel
					record={controller.selectedRecord}
					groups={controller.groups}
					{text}
					adminText={adminPageText}
					canEdit={controller.canManage}
					canEditOwnProfile={controller.isOwnRecord(controller.selectedRecord)}
					isSavingOwnProfile={controller.isSavingOwnProfile}
					onSaveOwnProfile={(profile) => controller.saveOwnProfile(profile)}
					isEditing={controller.selectedRecordIsEditing}
					editingRecord={controller.selectedEditingRecord}
					userRecords={controller.records}
					isSaving={controller.isSavingSelectedProfile}
					hasInvalidSupervisor={controller.hasInvalidSelectedSupervisor}
					onEdit={() => controller.selectedRecord && controller.editRecord(controller.selectedRecord)}
					onSave={() => controller.selectedRecord && controller.saveProfile(controller.selectedRecord.memberID)}
					onCancel={() => controller.selectedRecord && controller.cancelProfileEdit(controller.selectedRecord.memberID)}
				/>
			</Sheet.Content>
		</Sheet.Root>
	{/if}
</main>

<OrganizationInviteDialog bind:isOpen={isInviteOpen} onInvited={() => controller.load()} />

<OrganizationDiscardEditsDialog
	isOpen={controller.isConfirmingDiscard}
	{text}
	onKeepEditing={() => controller.keepEditingSelectedProfile()}
	onDiscard={() => controller.discardSelectedProfileEdits()}
/>

<OrganizationDeleteOrganizationDialog
	organizationName={controller.pendingDeleteOrganizationName}
	isDeleting={controller.isSavingGroups}
	{text}
	onKeep={() => controller.organizationEdit.keepPendingDelete()}
	onDelete={() => controller.deletePendingOrganization()}
/>

<OrganizationAddOrganizationDialog
	bind:isOpen={controller.isAddingGroup}
	bind:newGroupName={controller.newGroupName}
	bind:newGroupParentID={controller.newGroupParentID}
	groups={controller.groups}
	isSaving={controller.isSavingGroups}
	text={adminPageText.organization}
	inputID="new-organization-group"
	onAdd={() => controller.addGlobalGroup()}
	onCancel={() => controller.cancelAddGroup()}
	onOpenChange={(nextOpen) => controller.handleAddGroupOpenChange(nextOpen)}
/>
