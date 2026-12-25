<script lang="ts">
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Table from '$lib/components/ui/table';
	import { dataRoomText } from '$lib/data-room/text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { CompanyCirclesState } from './company-circles-state.svelte';
	import { hireDayOf, memberLabel, type CompanyMember, type MemberDialog } from './company-member';
	import MemberCircleBadges from './member-circle-badges.svelte';
	import MemberRowMenu from './member-row-menu.svelte';
	import ScrollingSettingsTable from './scrolling-settings-table.svelte';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	let {
		label,
		members,
		circles,
		ask
	}: {
		label: string;
		members?: CompanyMember[];
		circles?: CompanyCirclesState;
		ask: (member: CompanyMember, dialog: MemberDialog) => void;
	} = $props();

	const text = createPageText(companySettingsText);
	const circleText = createPageText(dataRoomText);
	const phone = new MediaQuery('(max-width: 639px)');
	const pendingRows = [0, 1, 2];
</script>

{#snippet columns()}
	<Table.Head class={circles ? 'w-[38%]' : 'w-[62%]'}>{text.name}</Table.Head>
	{#if circles}<Table.Head class="w-[24%]">{circleText.circles}</Table.Head>{/if}
	<Table.Head class="w-[14%]">{text.role}</Table.Head>
	<Table.Head class="w-[15%]">{text.hireDate}</Table.Head>
	<Table.Head class="w-[9%]"><span class="sr-only">{text.memberActions}</span></Table.Head>
{/snippet}

{#snippet roleBadge(member: CompanyMember)}
	<Badge variant={member.role === 'admin' ? 'secondary' : 'outline'}>{text.memberRoles[member.role]}</Badge>
{/snippet}

{#if !members}
	<div>
		<p role="status" aria-busy="true" aria-label={label} class="sr-only"></p>
		<div aria-hidden="true" class="divide-y sm:hidden">
			{#each pendingRows as row (row)}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3">
					<Skeleton class="size-10 shrink-0 rounded-full" />
					<div class="grid min-w-0 flex-1 gap-0.5">
						<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-24" /></div>
						<div class="flex h-4.5 items-center"><Skeleton class="h-3 w-40 max-w-full" /></div>
						<div class="flex h-4.5 items-center"><Skeleton class="h-3 w-28" /></div>
					</div>
					{#if circles}<div class="basis-full"><Skeleton class="h-5 w-16" /></div>{/if}
				</div>
			{/each}
		</div>
		<div aria-hidden="true" class="max-sm:hidden">
			<ScrollingSettingsTable {label} head={columns}>
				{#each pendingRows as row (row)}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell>
							<div class="flex items-center gap-2.5">
								<Skeleton class="size-8 shrink-0 rounded-full" />
								<div class="grid min-w-0 flex-1">
									<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-16" /></div>
									<div class="flex h-4.5 items-center"><Skeleton class="h-3 w-36 max-w-full" /></div>
								</div>
							</div>
						</Table.Cell>
						{#if circles}<Table.Cell><Skeleton class="h-5 w-16" /></Table.Cell>{/if}
						<Table.Cell><Skeleton class="h-5 w-12" /></Table.Cell>
						<Table.Cell><Skeleton class="h-3.5 w-20 max-w-full" /></Table.Cell>
						<Table.Cell></Table.Cell>
					</Table.Row>
				{/each}
			</ScrollingSettingsTable>
		</div>
	</div>
{:else if phone.current}
	<div role="list" aria-label={label} class="divide-y">
		{#each members as member (member.id)}
			{#snippet circleBadges()}
				{#if circles}<MemberCircleBadges memberID={member.id} {circles} />{/if}
			{/snippet}
			<SettingsRow title={memberLabel(member)} description={member.email || '-'} below={circles ? circleBadges : undefined} isListItem>
				{#snippet lead()}<PersonAvatar name={displayPersonName(member.name)} email={member.email} class="size-10" />{/snippet}
				{#snippet tags()}{@render roleBadge(member)}{/snippet}
				{#snippet details()}
					<p class="text-[13px] leading-4.5 text-muted-foreground tabular-nums">{text.hiredOn.replace('{date}', hireDayOf(member, currentLocale.value))}</p>
				{/snippet}
				{#snippet control()}<MemberRowMenu {member} {circles} {ask} />{/snippet}
			</SettingsRow>
		{/each}
	</div>
{:else}
	<ScrollingSettingsTable {label} head={columns}>
		{#each members as member (member.id)}
			<Table.Row>
				<Table.Cell>
					<div class="flex min-w-0 items-center gap-2.5">
						<PersonAvatar name={displayPersonName(member.name)} email={member.email} class="shrink-0" />
						<div class="grid min-w-0 flex-1">
							<span class="leading-5 font-medium wrap-anywhere">{memberLabel(member)}</span>
							<span class="text-[13px] leading-4.5 wrap-anywhere text-muted-foreground">{member.email || '-'}</span>
						</div>
					</div>
				</Table.Cell>
				{#if circles}<Table.Cell><MemberCircleBadges memberID={member.id} {circles} /></Table.Cell>{/if}
				<Table.Cell>{@render roleBadge(member)}</Table.Cell>
				<Table.Cell><span class="text-muted-foreground tabular-nums lg:whitespace-nowrap">{hireDayOf(member, currentLocale.value)}</span></Table.Cell>
				<Table.Cell><div class="flex justify-end"><MemberRowMenu {member} {circles} {ask} /></div></Table.Cell>
			</Table.Row>
		{/each}
	</ScrollingSettingsTable>
{/if}
