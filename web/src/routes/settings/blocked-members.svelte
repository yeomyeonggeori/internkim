<script lang="ts">
	import PersonNameCell from '$lib/components/person-name-cell.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Table from '$lib/components/ui/table';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { blockedMembers } from '$lib/messenger/blocked-members.svelte';
	import type { BlockedMember } from '$lib/messenger/member-blocks';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const blockText = createPageText(channelText);

	const listed = $derived(blockedMembers.members);
	let workingMemberID = $state<string | null>(null);

	const dayFormat = $derived(new Intl.DateTimeFormat(currentLocale.value, { dateStyle: 'medium' }));

	async function unblock(member: BlockedMember): Promise<void> {
		workingMemberID = member.memberID;
		try {
			await blockedMembers.unblock(member.memberID);
			toast.success(blockText.memberUnblocked.replace('{name}', member.name));
		} catch (failure) {
			console.error('a member was not unblocked', { memberID: member.memberID, failure });
			toast.error(blockText.unblockFailed);
		} finally {
			workingMemberID = null;
		}
	}

	onMount(blockedMembers.load);
</script>

<section class="grid gap-4">
	<header class="grid gap-1">
		<h2 class="text-xl font-semibold">{text.blockedMembers}</h2>
		<p class="text-sm text-muted-foreground">{text.blockedMembersDescription}</p>
	</header>
	<Card.Root>
		<Card.Content>
			{#if blockedMembers.hasLoadFailed}<p role="alert" class="text-sm text-destructive">{text.blockedMembersLoadFailed}</p>{/if}
			{#if listed || !blockedMembers.hasLoadFailed}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head class="sm:w-[50%]">{text.blockedMemberName}</Table.Head>
							<Table.Head class="w-[30%] max-sm:hidden">{text.blockedMemberAt}</Table.Head>
							<Table.Head><span class="sr-only">{blockText.unblockMember}</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#if !listed}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell class="h-11">
									<p role="status" aria-busy="true" aria-label={text.blockedMembers} class="sr-only"></p>
									<div aria-hidden="true" class="flex items-center gap-2"><Skeleton class="size-6 shrink-0 rounded-full" /><Skeleton class="h-3.5 w-20" /></div>
								</Table.Cell>
								<Table.Cell class="max-sm:hidden"><Skeleton aria-hidden="true" class="h-3.5 w-20" /></Table.Cell>
								<Table.Cell></Table.Cell>
							</Table.Row>
						{:else if listed.length === 0}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell colspan={3} class="p-0 whitespace-normal">
									<Empty.Root>
										<Empty.Header>
											<Empty.Title>{text.noBlockedMembers}</Empty.Title>
										</Empty.Header>
									</Empty.Root>
								</Table.Cell>
							</Table.Row>
						{/if}
						{#each listed ?? [] as member (member.memberID)}
							<Table.Row>
								<Table.Cell><PersonNameCell name={member.name} personID={member.memberID} /></Table.Cell>
								<Table.Cell class="text-muted-foreground max-sm:hidden">{dayFormat.format(new Date(member.blockedAt))}</Table.Cell>
								<Table.Cell>
									<div class="flex justify-end">
										<Button
											variant="outline"
											size="sm"
											aria-label={blockText.unblockNamedMember.replace('{name}', member.name)}
											disabled={workingMemberID === member.memberID}
											onclick={() => unblock(member)}
										>
											{blockText.unblockMember}
										</Button>
									</div>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
		</Card.Content>
	</Card.Root>
</section>
