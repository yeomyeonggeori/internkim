<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { onMount } from 'svelte';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { page } from '$app/state';
	import { z } from 'zod';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Tabs from '$lib/components/ui/tabs';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { supabase } from '$lib/supabase';
	import { isPasskeySupported, listPasskeys, refusalOf, registerPasskey } from '$lib/supabase-passkey';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import GuestSignIn from '$lib/task-invitation/guest-sign-in.svelte';
	import { sharedTaskBoardSchema, sharedTasks, sharedTaskTotal, type SharedTaskBoard } from '$lib/task-invitation/board';
	import { SharedTasksRefused, sharedTasksRequest, signedInEmail } from '$lib/task-invitation/guest';
	import { sharedTasksText } from '$lib/task-invitation/text';
	import TaskBoard from '../../../task/task-board.svelte';
	import TaskListView from '../../../task/task-list-view.svelte';
	import { taskText } from '../../../task/text';
	import { taskBusinessColor, taskTypeColor } from '../../../task/task-definition-colors';
	import type { TaskDefinitions } from '../../../task/task-types';

	const text = createPageText(sharedTasksText);
	const pageText = createPageText(taskText);
	const companyID = $derived(z.guid().parse(page.params.companyID));
	let board = $state<SharedTaskBoard | null>(null);
	let viewer = $state<string | null>(null);
	let isLoading = $state(true);
	let failure = $state('');
	let offersPasskey = $state(false);
	let view = $state('board');
	const tasks = $derived(board ? sharedTasks(board) : []);
	const hiddenCount = $derived(board ? sharedTaskTotal(board) - tasks.length : 0);
	const definitions = $derived(definitionsOf(board));

	function definitionsOf(shown: SharedTaskBoard | null): TaskDefinitions {
		const businesses = shown?.businesses ?? [];
		const types = shown?.types ?? [];
		return {
			categories: businesses.map((business) => business.name),
			categoryColors: colorsOf(businesses),
			types: types.map((type) => type.name),
			typeColors: colorsOf(types),
			sizes: []
		};
	}

	function colorsOf(named: { name: string; color?: string }[]): Record<string, string> {
		return Object.fromEntries(named.flatMap((item) => (item.color ? [[item.name, item.color]] : [])));
	}

	function statusLabel(status: string): string {
		const labels: Record<string, string> = pageText.status;
		return labels[status] ?? status;
	}

	async function load() {
		failure = '';
		isLoading = board === null;
		viewer = await signedInEmail();
		if (!viewer) {
			isLoading = false;
			return;
		}
		const passkeyRead = lacksPasskey();
		try {
			board = sharedTaskBoardSchema.parse(await sharedTasksRequest(`/api/v1/tasks/shared/${companyID}`));
			void passkeyRead.then((hasNoPasskey) => (offersPasskey = hasNoPasskey && board !== null));
		} catch (error) {
			board = null;
			failure = error instanceof SharedTasksRefused && error.status === 401 ? '' : userFacingFailure('share tasks companyIDguid request failed', error, { failed: text.failure });
		} finally {
			isLoading = false;
		}
	}

	async function lacksPasskey(): Promise<boolean> {
		if (!isPasskeySupported()) return false;
		return listPasskeys().then(
			(passkeys) => passkeys.length === 0,
			() => false
		);
	}

	async function addPasskey() {
		try {
			await registerPasskey();
			offersPasskey = false;
			toast.success(text.passkeyRegistered);
		} catch (error) {
			if (refusalOf(error) !== 'cancelled') toast.error(userFacingFailure('share tasks companyIDguid request failed', error, { failed: text.failure }));
		}
	}

	async function signOut() {
		await supabase().auth.signOut();
		board = null;
		viewer = null;
		offersPasskey = false;
	}

	function cannotUpdate(): boolean {
		return false;
	}

	function noStatusOptions(): [] {
		return [];
	}

	function noEmail(): string {
		return '';
	}

	async function ignoreStatusChange(): Promise<void> {}

	function ignoreTask(): void {}

	onMount(load);
</script>

<svelte:head><title>{board ? `${board.company.name} · ${text.pageTitle}` : text.pageTitle}</title><meta name="robots" content="noindex" /></svelte:head>
{#if failure}<NoticeStrip icon={TriangleAlertIcon} title={failure} />{/if}
<div class="overflow-x-clip">
<main class="@container/task mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-10 [--task-board-gutter:1rem] md:px-6 md:[--task-board-gutter:max(1.5rem,calc((100vw-64rem)/2+1.5rem))]">
	<header class="flex flex-wrap items-end justify-between gap-3">
		<div class="grid gap-1">
			{#if isLoading}<div aria-hidden="true" class="flex h-[1lh] items-center text-2xl"><Skeleton class="h-6 w-40" /></div>{:else}<h1 class="text-2xl font-semibold">{board?.company.name ?? text.pageTitle}</h1>{/if}
			<div class="flex min-h-5 items-center text-sm text-muted-foreground">{#if viewer}{text.viewer.replace('{email}', viewer)}{:else if isLoading}<Skeleton aria-hidden="true" class="h-4 w-48" />{/if}</div>
		</div>
		{#if viewer}
			<div class="flex items-center gap-2">
				<RefreshButton label={text.refresh} variant="ghost" size="icon-sm" refresh={load} />
				<Button variant="ghost" size="sm" onclick={signOut}>{text.signOut}</Button>
			</div>
		{/if}
	</header>
	{#if offersPasskey}
		<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
			<p class="text-sm">{text.passkeyOffer}</p>
			<Button size="sm" variant="outline" onclick={addPasskey}>{text.registerPasskey}</Button>
		</div>
	{/if}
	{#if !isLoading && !viewer}
		<section class="grid max-w-md gap-4">
			<p class="text-sm text-muted-foreground">{text.signInAgain}</p>
			<GuestSignIn onSignedIn={load} />
		</section>
	{:else if isLoading}
		<div role="status" aria-label={text.pageTitle} aria-busy="true">
			<div aria-hidden="true" class="grid gap-2">
				<div class="flex h-8 items-center"><Skeleton class="h-4 w-3/5" /></div>
				<div class="flex h-8 items-center"><Skeleton class="h-4 w-1/2" /></div>
				<div class="flex h-8 items-center"><Skeleton class="h-4 w-2/5" /></div>
			</div>
		</div>
	{:else if board}
		<Tabs.Root bind:value={view} class="grid gap-4">
			<Tabs.List>
				<Tabs.Trigger value="board">{pageText.task.viewTabs.board}</Tabs.Trigger>
				<Tabs.Trigger value="list">{pageText.task.viewTabs.list}</Tabs.Trigger>
			</Tabs.List>
		</Tabs.Root>
		{#if view === 'board'}
			<TaskBoard
				{tasks}
				allTasks={tasks}
				boardText={pageText.task.board}
				etcLabel={pageText.task.etcLabel}
				{statusLabel}
				openTask={ignoreTask}
				moveTask={ignoreTask}
				pendingTaskIDs={[]}
				canUpdateTask={cannotUpdate}
				businessColor={(business) => taskBusinessColor(business, definitions)}
				taskTypeColor={(type) => taskTypeColor(type, definitions)}
				childProgressLabel={pageText.task.relationships.progressLabel}
				memberEmail={noEmail}
				participantScope="other"
			/>
		{:else}
		<div class="grid gap-2">
			<TaskListView
				{tasks}
				emptyLabel={text.empty}
				showEmpty={true}
				text={pageText}
				statusOptionsForTask={noStatusOptions}
				pendingStatusTaskID=""
				{statusLabel}
				updateTaskStatus={ignoreStatusChange}
				canUpdateTask={cannotUpdate}
				focusedTaskID=""
				memberEmail={noEmail}
				businessColor={(business) => taskBusinessColor(business, definitions)}
				taskTypeColor={(type) => taskTypeColor(type, definitions)}
			/>
		</div>
		{/if}
		{#if hiddenCount > 0}<p class="text-xs text-muted-foreground tabular-nums">{text.moreTasks.replace('{count}', String(hiddenCount))}</p>{/if}
	{/if}
</main>
</div>
