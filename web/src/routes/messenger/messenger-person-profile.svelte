<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { mailComposePathOf } from '$lib/app-shell';
	import BriefcaseBusinessIcon from '@lucide/svelte/icons/briefcase-business';
	import ComponentIcon from '@lucide/svelte/icons/component';
	import MailIcon from '@lucide/svelte/icons/mail';
	import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
	import PhoneIcon from '@lucide/svelte/icons/phone';
	import TimerIcon from '@lucide/svelte/icons/timer';
	import UserRoundIcon from '@lucide/svelte/icons/user-round';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import { memberRoleLook, memberRolesOf } from '$lib/components/member/member-role';
	import { memberText } from '$lib/components/member/member-text';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Item from '$lib/components/ui/item';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { MentionPerson } from '$lib/messenger/mention-candidates';
	import {
		onPersonProfilesUpdated,
		personProfileRecordOf,
		rememberedPersonProfile,
		type PersonProfileRecord
	} from '$lib/messenger/person-profile-record';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { responsibleMemberIDOf } from '$lib/organization/responsible-member';
	import type { UserRecord } from '$lib/organization/types';
	import OrganizationPersonDetails from '../organization/organization-person-details.svelte';
	import { organizationTenure } from '../organization/organization-tenure';
	import { organizationDirectoryText } from '../organization/text';

	let {
		open = $bindable(false),
		person,
		onMessage
	}: {
		open?: boolean;
		person: MentionPerson | undefined;
		onMessage: (person: MentionPerson) => void;
	} = $props();

	const text = createPageText(channelText);
	const memberLabels = createPageText(memberText);
	const organizationText = createPageText(organizationDirectoryText);
	const pendingDetails = $derived([
		{ icon: MailIcon, label: organizationText.email, valueWidth: 'w-40' },
		{ icon: PhoneIcon, label: organizationText.phoneNumber, valueWidth: 'w-28' },
		{ icon: ComponentIcon, label: organizationText.primaryOrganization, valueWidth: 'w-16' },
		{ icon: BriefcaseBusinessIcon, label: organizationText.position, valueWidth: 'w-24' },
		{ icon: UserRoundIcon, label: organizationText.directSupervisor, valueWidth: 'w-32' },
		{ icon: TimerIcon, label: organizationText.hireDate, valueWidth: 'w-20' }
	]);
	let loadedProfile = $state<{ key: string; record: PersonProfileRecord | undefined } | undefined>(undefined);
	let isLoadingProfile = $state(false);
	let readSequence = 0;

	function personKeyOf(candidate: MentionPerson | undefined): string {
		if (!candidate) return '';
		return `${candidate.memberID ?? ''}:${candidate.externalID}`;
	}

	onMount(() => {
		return onPersonProfilesUpdated(() => {
			if (!open || !person) return;
			const updated = rememberedPersonProfile(person);
			if (updated) loadedProfile = { key: personKeyOf(person), record: updated };
		});
	});

	$effect(() => {
		if (!open || !person) {
			readSequence += 1;
			isLoadingProfile = false;
			return;
		}
		const wanted = person;
		const wantedKey = personKeyOf(wanted);
		const sequence = ++readSequence;
		const remembered = rememberedPersonProfile(wanted);
		if (remembered) {
			loadedProfile = { key: wantedKey, record: remembered };
			isLoadingProfile = false;
			return;
		}
		isLoadingProfile = untrack(() => loadedProfile?.key) !== wantedKey;
		personProfileRecordOf(wanted)
			.then((found) => {
				if (sequence === readSequence) loadedProfile = { key: wantedKey, record: found };
			})
			.catch((failure: unknown) => console.warn('the person profile did not load', { externalID: wanted.externalID, failure }))
			.finally(() => {
				if (sequence === readSequence) isLoadingProfile = false;
			});
	});

	const profile = $derived(
		person && loadedProfile?.key === personKeyOf(person) ? loadedProfile.record : undefined
	);

	const shownRecord = $derived.by<UserRecord | undefined>(() => {
		if (profile) return profile.record;
		if (!person) return undefined;
		return {
			memberID: person.memberID ?? '',
			email: '',
			handle: '',
			name: person.name,
			role: 'member',
		};
	});

	const teamName = $derived.by(() => {
		const groupID = profile?.record.groupID?.trim();
		if (!groupID) return '';
		return profile?.groups.find((group) => group.id === groupID)?.name ?? '';
	});

	const roles = $derived.by(() => {
		const current = profile;
		if (!current) return [];
		const teamRecords = current.record.groupID
			? current.userRecords.filter((candidate) => candidate.groupID === current.record.groupID)
			: [];
		return memberRolesOf(current.record.memberID, current.representativeID, responsibleMemberIDOf(teamRecords));
	});

	const tenure = $derived.by(() => {
		const hireDate = profile?.record.hireDate;
		const computed = organizationTenure(hireDate, new Date());
		if (!computed || !hireDate) return undefined;
		const label = computed.years
			? `${computed.years}${organizationText.tenureYearUnit}+`
			: `${computed.months}${organizationText.tenureMonthUnit}`;
		return {
			label,
			detail: `${hireDate} · ${computed.years}${organizationText.tenureYearUnit} ${computed.months}${organizationText.tenureMonthUnit}`
		};
	});

	const shownName = $derived(displayPersonName(profile?.record.name || person?.name || ''));
	const phoneNumber = $derived(profile?.record.phoneNumber?.trim() ?? '');
	const email = $derived(profile?.record.email?.trim() ?? '');
	const subtitle = $derived([teamName, profile?.record.jobTitle].filter(Boolean).join(' · '));
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="z-(--layer-panel-popout) gap-0 p-0 sm:max-w-sm" closeLabel={text.closePersonProfile}>
		<Sheet.Header class="border-b">
			<Sheet.Title>{text.personProfile}</Sheet.Title>
		</Sheet.Header>
		{#if person}
			<div class="no-scrollbar flex min-h-0 flex-col overflow-y-auto overscroll-contain" data-testid="messenger-person-profile">
				<div class="flex flex-col items-center gap-1.5 px-6 pt-8 pb-6 text-center">
					<PersonAvatar
						class="mb-2 size-24"
						name={shownName}
						email={email}
						externalID={person.externalID}
						memberID={person.memberID ?? profile?.record.memberID ?? ''}
					/>
					<p class="text-xl font-semibold break-all">{shownName}</p>
					{#if isLoadingProfile}
						<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-32" /></div>
						<Skeleton aria-hidden="true" class="mt-1 h-5 w-14 rounded-full" />
					{/if}
					{#if subtitle}
						<p class="text-muted-foreground text-sm">{subtitle}</p>
					{/if}
					{#if roles.length > 0 || tenure}
						<div class="mt-1 flex flex-wrap items-center justify-center gap-1.5">
							{#each roles as role (role)}
								{@const look = memberRoleLook[role]}
								<Badge variant="secondary" class={look.class}><look.icon />{memberLabels[role]}</Badge>
							{/each}
							{#if tenure}
								<Tooltip.Root>
									<Tooltip.Trigger>
										{#snippet child({ props })}
											<Badge {...props} variant="outline" class="bg-background h-5 gap-1 rounded-full px-1.5 font-normal tabular-nums">
												<TimerIcon class="size-3" />
												{tenure.label}
											</Badge>
										{/snippet}
									</Tooltip.Trigger>
									<Tooltip.Content side="top">{tenure.detail}</Tooltip.Content>
								</Tooltip.Root>
							{/if}
						</div>
					{/if}
				</div>
				<div class="grid grid-cols-3 gap-2 px-4">
					<Button variant="secondary" class="h-auto flex-col gap-1 py-3 text-xs font-medium" onclick={() => onMessage(person)}>
						<MessageCircleIcon class="size-5" />
						{text.sendDirectMessage}
					</Button>
					{#if phoneNumber}
						<Button variant="secondary" class="h-auto flex-col gap-1 py-3 text-xs font-medium" href={`tel:${phoneNumber}`} title={phoneNumber}>
							<PhoneIcon class="size-5" />
							{text.callPhone}
						</Button>
					{:else}
						<Button variant="secondary" class="h-auto flex-col gap-1 py-3 text-xs font-medium" disabled title={isLoadingProfile ? undefined : memberLabels.noPhoneNumber}>
							<PhoneIcon class="size-5" />
							{text.callPhone}
						</Button>
					{/if}
					{#if email}
						<Button variant="secondary" class="h-auto flex-col gap-1 py-3 text-xs font-medium" href={mailComposePathOf(page.url.pathname, email)} title={email}>
							<MailIcon class="size-5" />
							{text.sendEmail}
						</Button>
					{:else}
						<Button variant="secondary" class="h-auto flex-col gap-1 py-3 text-xs font-medium" disabled title={memberLabels.sendEmail}>
							<MailIcon class="size-5" />
							{text.sendEmail}
						</Button>
					{/if}
				</div>
				<div class="px-4 py-5">
					{#if isLoadingProfile}
						<span role="status" class="sr-only">{text.loadingPeople}</span>
						<Item.Group class="gap-2" aria-busy="true">
							{#each pendingDetails as detail (detail.label)}
								<Item.Root variant="muted" size="sm">
									<Item.Media variant="icon"><detail.icon /></Item.Media>
									<Item.Content>
										<Item.Description>{detail.label}</Item.Description>
										<Item.Title class="h-[1lh] w-full"><Skeleton aria-hidden="true" class="bg-foreground/8 h-3.5 {detail.valueWidth}" /></Item.Title>
									</Item.Content>
								</Item.Root>
							{/each}
						</Item.Group>
					{:else if shownRecord}
						<OrganizationPersonDetails
							record={shownRecord}
							groups={profile?.groups ?? []}
							userRecords={profile?.userRecords ?? []}
							text={organizationText}
						/>
					{/if}
				</div>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
