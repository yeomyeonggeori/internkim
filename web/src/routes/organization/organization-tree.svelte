<script lang="ts">
	import CountBadge from '$lib/components/count-badge.svelte';
	import PageScroll from '$lib/components/page-scroll.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Button } from '$lib/components/ui/button';
	import { MediaQuery } from 'svelte/reactivity';
	import Building2Icon from '@lucide/svelte/icons/building-2';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import GripVerticalIcon from '@lucide/svelte/icons/grip-vertical';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import ComponentIcon from '@lucide/svelte/icons/component';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import EllipsisVerticalIcon from '@lucide/svelte/icons/ellipsis-vertical';
	import OrganizationAvatarStack from './organization-avatar-stack.svelte';
	import { organizationTreeDrag } from './organization-tree-drag-action';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import {
		organizationOrganizationMovePreview,
		organizationOrganizationSubtreeIDs,
		organizationOrganizationTreeIndex,
		type OrganizationOrganizationMovePreview,
		type OrganizationOrganizationTree,
		type OrganizationOrganizationTreeNode
	} from './organization-tree-model';
	import type { organizationDirectoryText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	let {
		tree,
		canManage,
		isEditing,
		isSaving,
		isAwaitingTeams,
		text,
		onSelect,
		onAddOrganization,
		onBeginEdit,
		onCancelEdit,
		onSaveEdit,
		onMove,
		onDelete
	}: {
		tree: OrganizationOrganizationTree;
		canManage: boolean;
		isEditing: boolean;
		isSaving: boolean;
		isAwaitingTeams: boolean;
		text: PageText<typeof organizationDirectoryText>;
		onSelect: (organizationID: string) => void;
		onAddOrganization: () => void;
		onBeginEdit: () => void;
		onCancelEdit: () => void;
		onSaveEdit: () => void | Promise<void>;
		onMove: (groupID: string, insertionIndex: number, depth: number) => void;
		onDelete: (groupID: string) => void;
	} = $props();

	let treeElement = $state<HTMLElement | null>(null);
	const isMobile = new MediaQuery('(max-width: 639px)');
	let expandedGroupIDs = $state<Record<string, boolean>>({});
	let draggedGroupID = $state('');
	let dragClientX = $state(0);
	let dragClientY = $state(0);
	let movePreview = $state<OrganizationOrganizationMovePreview>();
	const treeIndex = $derived(organizationOrganizationTreeIndex(tree.nodes));
	const draggedSubtreeGroupIDs = $derived(organizationOrganizationSubtreeIDs(tree.nodes, draggedGroupID));
	const remainingGroupIDs = $derived(tree.nodes.filter((node) => !draggedSubtreeGroupIDs.has(node.id)).map((node) => node.id));
	const visibleNodes = $derived(isEditing ? tree.nodes : tree.nodes.filter(isNodeVisible));
	const draggedNode = $derived(treeIndex.nodeByID.get(draggedGroupID));
	const previewBeforeGroupID = $derived(movePreview ? remainingGroupIDs[movePreview.insertionIndex] ?? '' : '');
	const isPreviewAtEnd = $derived(Boolean(movePreview && movePreview.insertionIndex === remainingGroupIDs.length));

	function isExpanded(groupID: string): boolean {
		return expandedGroupIDs[groupID] !== false;
	}

	function isNodeVisible(node: OrganizationOrganizationTreeNode): boolean {
		let parentID = node.parentID;
		while (parentID) {
			if (!isExpanded(parentID)) return false;
			parentID = treeIndex.nodeByID.get(parentID)?.parentID ?? '';
		}
		return true;
	}

	function hasChildren(groupID: string): boolean {
		return treeIndex.groupIDsWithChildren.has(groupID);
	}

	function childCount(groupID: string): number {
		return tree.nodes.filter((node) => node.parentID === groupID).length;
	}

	function selectNode(groupID: string): void {
		if (isEditing) return;
		onSelect(groupID);
		if (hasChildren(groupID)) expandGroup(groupID);
	}

	function expandGroup(groupID: string): void {
		expandedGroupIDs = { ...expandedGroupIDs, [groupID]: true };
	}

	function toggleExpanded(groupID: string): void {
		expandedGroupIDs = { ...expandedGroupIDs, [groupID]: !isExpanded(groupID) };
	}

	function startDrag(groupID: string, clientX: number, clientY: number): void {
		draggedGroupID = groupID;
		feelHaptic('touch');
		updateDrag(clientX, clientY);
	}

	function updateDrag(clientX: number, clientY: number): void {
		if (!draggedGroupID || !treeElement) return;
		dragClientX = clientX;
		dragClientY = clientY;
		const remainingRows = Array.from(treeElement.querySelectorAll<HTMLElement>('[data-organization-row]'))
			.filter((element) => !draggedSubtreeGroupIDs.has(element.dataset.organizationRow ?? ''));
		const insertionIndex = remainingRows.filter((element) => clientY >= element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2).length;
		const treeBox = treeElement.getBoundingClientRect();
		const requestedDepth = Math.max(0, Math.round((clientX - treeBox.left - 28) / 24));
		movePreview = organizationOrganizationMovePreview(tree.nodes, draggedGroupID, insertionIndex, requestedDepth);
	}

	function finishDrag(): void {
		if (draggedGroupID && movePreview) {
			feelHaptic('touch');
			onMove(draggedGroupID, movePreview.insertionIndex, movePreview.depth);
		}
		clearDrag();
	}

	function clearDrag(): void {
		draggedGroupID = '';
		movePreview = undefined;
	}

	function previewLabel(): string {
		if (!movePreview?.parentID) return text.dragTopLevel;
		const parentName = treeIndex.nodeByID.get(movePreview.parentID)?.name ?? text.allOrganizations;
		return `${parentName} ${text.dragUnderPrefix}`;
	}

</script>

<div class="flex h-full min-h-0 flex-col border-r" data-testid="organization-sidebar">
	<PageScroll bind:ref={treeElement} class="px-2 *:first:mt-3 *:last:mb-4" data-testid="organization-tree">
		<div class="hover:bg-accent/50 flex min-h-11 items-center gap-1 rounded-md pr-1 pl-2 sm:min-h-9">
			<button
				type="button"
				class="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-sm sm:min-h-0"
				onclick={() => !isEditing && onSelect('')}
				data-testid="organization-root"
			>
				<span class="text-muted-foreground grid size-6 shrink-0 place-items-center">
					<Building2Icon class="size-4" />
				</span>
				<span class="min-w-0 truncate">{tree.root.name}</span>
				{#if childCount('') > 0}
					<CountBadge count={childCount('')} label={text.organization}>
						{#snippet icon()}
							<ComponentIcon class="size-3" />
						{/snippet}
					</CountBadge>
				{/if}
			</button>
			{#if canManage && !isEditing}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="ghost" size="icon-sm" aria-label={text.organizationActions}>
								<EllipsisVerticalIcon class="size-4" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item onSelect={onAddOrganization}>{text.addOrganization}</DropdownMenu.Item>
						<DropdownMenu.Item onSelect={onBeginEdit}>{text.editOrganizations}</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
			{#if canManage && isEditing}
				<Button type="button" variant="ghost" size="sm" disabled={isSaving} onclick={onCancelEdit}>{text.cancelOrganizationEdit}</Button>
				<Button type="button" size="sm" disabled={isSaving} onclick={() => void onSaveEdit()}>{text.saveOrganizations}</Button>
			{/if}
		</div>

		{#if isAwaitingTeams}
			{#each ['w-24', 'w-32'] as widthClass (widthClass)}
				<div class="relative flex min-h-11 items-center gap-1 pr-2 pl-6 sm:min-h-9" aria-hidden="true">
					<span class="bg-border absolute inset-y-0 left-5 w-px"></span>
					<span class="grid size-6 shrink-0 place-items-center"><Skeleton class="size-4" /></span>
					<Skeleton class={`h-4 ${widthClass}`} />
				</div>
			{/each}
		{/if}

		{#each visibleNodes as node (node.id)}
			{@const displayDepth = isMobile.current && !isEditing ? Math.min(node.depth, 2) : node.depth}
			{#if movePreview && previewBeforeGroupID === node.id}
				<div class="relative h-8" data-testid="organization-drop-preview" style={`margin-left: ${movePreview.depth * 24 + 12}px`}>
					<div class="absolute left-0 right-0 top-4 h-0.5 rounded-full bg-primary"><span class="absolute -left-1 -top-[3px] size-2 rounded-full bg-primary"></span></div>
					<span class="absolute right-0 -top-1 rounded-md bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground">{previewLabel()}</span>
				</div>
			{/if}
			<div
				class={['relative flex min-h-11 items-center gap-1 rounded-md pr-2 hover:bg-accent/50 sm:min-h-9', draggedSubtreeGroupIDs.has(node.id) && 'opacity-40']}
				style={`padding-left: ${(displayDepth + 1) * 16 + 8}px`}
				data-organization-row={node.id}
				data-testid={`organization-row-${node.id}`}
			>
				{#each { length: displayDepth + 1 } as _, level (level)}
					<span class="bg-border absolute inset-y-0 w-px" style={`left: ${level * 16 + 20}px`} aria-hidden="true"></span>
				{/each}
				{#if isEditing}
					<span
						class="text-muted-foreground hover:bg-accent grid size-11 shrink-0 touch-none place-items-center rounded-md sm:size-6"
						aria-hidden="true"
						data-testid={`organization-drag-handle-${node.id}`}
						use:organizationTreeDrag={{ groupID: node.id, onStart: startDrag, onMove: updateDrag, onEnd: finishDrag, onCancel: clearDrag }}
					>
						<GripVerticalIcon class="size-4" />
					</span>
				{/if}
				{#if !isEditing}
					{#if hasChildren(node.id)}
						<button
							type="button"
							class="text-muted-foreground hover:bg-accent grid size-11 shrink-0 place-items-center rounded-md sm:size-6"
							aria-expanded={isExpanded(node.id)}
							aria-label={`${node.name} ${isExpanded(node.id) ? text.collapseOrganization : text.expandOrganization}`}
							onclick={() => toggleExpanded(node.id)}
						>
							{#if isExpanded(node.id)}
								<ChevronDownIcon class="size-4" />
							{:else}
								<ChevronRightIcon class="size-4" />
							{/if}
						</button>
					{:else}
						<span class="text-muted-foreground grid size-6 shrink-0 place-items-center">
							<ComponentIcon class="size-4" />
						</span>
					{/if}
				{/if}
				<button
					type="button"
					class="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-sm sm:min-h-0"
					aria-label={node.name}
					onclick={() => selectNode(node.id)}
				>
					<span class="min-w-0 truncate">{node.name}</span>
					{#if hasChildren(node.id)}
						<CountBadge count={childCount(node.id)} label={text.organization}>
							{#snippet icon()}
								<ComponentIcon class="size-3" />
							{/snippet}
						</CountBadge>
					{/if}
				</button>
				{#if !isEditing && !hasChildren(node.id)}
					<OrganizationAvatarStack records={node.aggregateRecords} memberCountUnit={text.memberCountUnit} />
				{/if}
				{#if isEditing}
					<Button
						type="button"
						variant="ghost"
						size="icon-sm"
						class="text-muted-foreground hover:text-destructive"
						disabled={isSaving}
						aria-label={`${node.name} ${text.deleteOrganization}`}
						data-testid={`organization-delete-${node.id}`}
						onclick={() => onDelete(node.id)}
					>
						<Trash2Icon class="size-4" />
					</Button>
				{/if}
			</div>
		{/each}

		{#if movePreview && isPreviewAtEnd}
			<div class="relative h-8" data-testid="organization-drop-preview" style={`margin-left: ${movePreview.depth * 24 + 12}px`}>
				<div class="absolute left-0 right-0 top-4 h-0.5 rounded-full bg-primary"><span class="absolute -left-1 -top-[3px] size-2 rounded-full bg-primary"></span></div>
				<span class="absolute right-0 -top-1 rounded-md bg-primary px-2 py-1 text-[10px] font-semibold text-primary-foreground">{previewLabel()}</span>
			</div>
		{/if}
	</PageScroll>
</div>

{#if draggedNode}
	<div
		class="pointer-events-none fixed z-(--layer-dragged) flex h-12 w-52 items-center gap-2 rounded-xl border border-primary/40 bg-background px-3 text-sm font-semibold shadow-xl"
		style={`left: ${dragClientX + 12}px; top: ${dragClientY + 12}px`}
		data-testid="organization-drag-card"
	>
		<GripVerticalIcon class="size-4 text-muted-foreground" />
		<span class="truncate">{draggedNode.name}</span>
	</div>
{/if}
