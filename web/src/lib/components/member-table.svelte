<script lang="ts">
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Table from '$lib/components/ui/table';
	import * as Empty from '$lib/components/ui/empty';
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	export type TabledMember = {
		id: string;
		name: string;
		email: string;
		hireDate?: string;
		role: string;
	};

	export type MemberTableText = {
		name: string;
		email: string;
		hireDate: string;
		role: string;
		empty: string;
	};

	type Props = {
		members: TabledMember[];
		isLoading?: boolean;
		hasLoadError?: boolean;
		text: MemberTableText;
		minimumWidth?: string;
		extraHeaders?: Snippet;
		extraCells?: Snippet<[TabledMember]>;
		mobileExtra?: Snippet<[TabledMember]>;
		mobileAction?: Snippet<[TabledMember]>;
		extraColumnCount?: number;
	};

	let {
		members,
		isLoading = false,
		hasLoadError = false,
		text,
		minimumWidth = 'min-w-[560px]',
		extraHeaders,
		extraCells,
		mobileExtra,
		mobileAction,
		extraColumnCount = 0
	}: Props = $props();

	const pendingRows = [0, 1, 2];
	const headClass = 'h-10 text-xs font-medium uppercase tracking-wide text-muted-foreground';
	const isMobile = new MediaQuery('(max-width: 639px)');
	const isNobodyKnown = $derived(isLoading && members.length === 0);
</script>

{#snippet pendingListItem()}
	<li aria-hidden="true" class="flex items-start gap-3 py-3 first:pt-0">
		<Skeleton class="size-10 shrink-0 rounded-full" />
		<div class="min-w-0 flex-1">
			<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-20" /></div>
			<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-44 max-w-full" /></div>
			<div class="mt-2 flex h-5 items-center gap-2"><Skeleton class="h-5 w-14" /><Skeleton class="h-3 w-28" /></div>
		</div>
	</li>
{/snippet}

{#snippet pendingTableRow()}
	<Table.Row aria-hidden="true" class="hover:bg-transparent">
		<Table.Cell class="h-12"><div class="flex items-center gap-2"><Skeleton class="size-7 shrink-0 rounded-full" /><Skeleton class="h-3.5 w-16" /></div></Table.Cell>
		<Table.Cell><Skeleton class="h-3.5 w-40" /></Table.Cell>
		<Table.Cell><Skeleton class="h-3.5 w-20" /></Table.Cell>
		<Table.Cell><Skeleton class="h-5 w-14" /></Table.Cell>
		{#if extraColumnCount > 0}<Table.Cell colspan={extraColumnCount}></Table.Cell>{/if}
	</Table.Row>
{/snippet}

{#if !hasLoadError || members.length > 0 || isLoading}
{#if isLoading}<p role="status" aria-busy="true" class="sr-only">{text.name}</p>{/if}
{#if isNobodyKnown}
	<ul class="divide-y sm:hidden">{#each pendingRows as row (row)}{@render pendingListItem()}{/each}</ul>
{:else if isMobile.current}
	<ul class="divide-y" aria-label={text.name}>
		{#each members as member (member.id)}
			<li class="grid min-w-0 gap-3 py-3 first:pt-0">
				<div class="flex min-w-0 items-start gap-3">
					<PersonAvatar name={displayPersonName(member.name)} email={member.email} class="size-10 shrink-0" />
					<div class="min-w-0 flex-1">
						<p class="break-words font-medium">{displayPersonName(member.name)}</p>
						<p class="break-all text-sm text-muted-foreground">{member.email || '-'}</p>
						<div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
							<Badge variant={member.role === 'admin' ? 'secondary' : 'outline'}>{member.role}</Badge>
							<span>{text.hireDate}: {member.hireDate || '-'}</span>
						</div>
					</div>
					{@render mobileAction?.(member)}
				</div>
				{@render mobileExtra?.(member)}
			</li>
		{:else}
			<li><Empty.Root><Empty.Header><Empty.Title>{text.empty}</Empty.Title></Empty.Header></Empty.Root></li>
		{/each}
	</ul>
{/if}
{#if isNobodyKnown || !isMobile.current}
<div class={['overflow-x-auto rounded-lg border', isNobodyKnown && 'max-sm:hidden']}>
	<Table.Root class={minimumWidth}>
		<Table.Header class="bg-muted/40">
			<Table.Row class="hover:bg-transparent">
				<Table.Head class="{headClass} w-[28%]">{text.name}</Table.Head>
				<Table.Head class="{headClass} w-[34%]">{text.email}</Table.Head>
				<Table.Head class="{headClass} w-[16%]">{text.hireDate}</Table.Head>
				<Table.Head class="{headClass} w-[12%]">{text.role}</Table.Head>
				{@render extraHeaders?.()}
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each members as member (member.id)}
				<Table.Row>
					<Table.Cell class="font-medium">
						<div class="flex items-center gap-2">
							<PersonAvatar name={displayPersonName(member.name)} email={member.email} class="size-7" />
							{displayPersonName(member.name)}
						</div>
					</Table.Cell>
					<Table.Cell class="text-muted-foreground">{member.email || '-'}</Table.Cell>
					<Table.Cell class="text-muted-foreground">{member.hireDate || '-'}</Table.Cell>
					<Table.Cell>
						<Badge variant={member.role === 'admin' ? 'secondary' : 'outline'}>{member.role}</Badge>
					</Table.Cell>
					{@render extraCells?.(member)}
				</Table.Row>
			{/each}
			{#if isNobodyKnown}
				{#each pendingRows as row (row)}{@render pendingTableRow()}{/each}
			{:else if members.length === 0}
				<Table.Row class="hover:bg-transparent">
					<Table.Cell colspan={4 + extraColumnCount} class="whitespace-normal p-0">
						<Empty.Root><Empty.Header><Empty.Title>{text.empty}</Empty.Title></Empty.Header></Empty.Root>
					</Table.Cell>
				</Table.Row>
			{/if}
		</Table.Body>
	</Table.Root>
</div>
{/if}
{/if}
