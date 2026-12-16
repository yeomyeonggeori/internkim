<script lang="ts">
	import AudioLinesIcon from '@lucide/svelte/icons/audio-lines';
	import DoorOpenIcon from '@lucide/svelte/icons/door-open';
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { personInSpaceOf, spaceOf, type MeetingPerson, type MeetingSpaces } from '$lib/meetings/meeting-view';
	import type { AgentActivity } from '$lib/interpretation/interpretation';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let {
		people,
		spaces,
		agentActivity
	}: { people: MeetingPerson[]; spaces: MeetingSpaces | null; agentActivity: AgentActivity | null } = $props();

	const text = createPageText(meetingText);
	const interpretation = createPageText(interpretationText);
	const you = $derived(people.find((person) => person.isYou));
	const mySpace = $derived(you ? spaceOf(spaces, you.key) : undefined);
	const groups = $derived([
		...(spaces?.list ?? []).map((space) => ({ space, members: people.filter((person) => space.personKeys.includes(person.key)) })),
		{ space: null, members: people.filter((person) => !spaceOf(spaces, person.key)) }
	]);
	const canShareWith = (person: MeetingPerson) => spaces !== null && !person.isYou && !mySpace?.personKeys.includes(person.key);
</script>

{#snippet personRow(person: MeetingPerson)}
	{@const inSpace = personInSpaceOf(spaces, person.key)}
	<li class="group/person flex h-11 items-center gap-3">
		<PersonAvatar name={person.name} memberID={person.memberID} seed={person.key} class="size-8" />
		<span class="min-w-0 flex-1 truncate text-sm">
			{person.name}{#if person.isYou}<span class="text-muted-foreground">{` (${text.you})`}</span>{/if}
		</span>
		{#if person.isGuest}<span class="text-muted-foreground text-xs">{text.guest}</span>{/if}
		{#if inSpace?.playsSound}<Volume2Icon class="text-muted-foreground size-4" aria-label={text.playsSound} />{/if}
		{#if !person.isMicrophoneOn}
			<MicOffIcon class="text-muted-foreground size-4" aria-label={text.microphoneOff} />
		{:else if person.isSpeaking}
			<AudioLinesIcon class="size-4" aria-label={inSpace?.isAudible ? text.audibleMicrophone : undefined} />
		{/if}
		{#if canShareWith(person)}
			<TooltipIconButton label={text.shareSpace} side="left" variant="ghost" size="icon-sm" class="opacity-0 group-hover/person:opacity-100 focus-visible:opacity-100" onclick={() => spaces?.shareWith(person.key)}>
				<DoorOpenIcon />
			</TooltipIconButton>
		{/if}
	</li>
{/snippet}

<div class="grid gap-3">
	{#if agentActivity}
		<ul class="grid">
			<li class="flex h-11 items-center gap-3">
				<PersonAvatar name={interpretation.agentName} seed="internkim" class="size-8" />
				<span class="min-w-0 flex-1 truncate text-sm">{interpretation.agentName}</span>
				<span class="text-muted-foreground text-xs">{interpretation.activities[agentActivity]}</span>
			</li>
		</ul>
	{/if}
	{#each groups as group (group.space?.key ?? 'apart')}
		{#if group.members.length > 0}
			{#if group.space}
				<section class="grid gap-0.5 rounded-md border px-2.5 pt-2 pb-0.5">
					<h3 class="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
						<DoorOpenIcon class="size-3.5" aria-hidden="true" />{text.spaceGroup.replace('{count}', String(group.members.length))}
					</h3>
					<ul class="grid">{#each group.members as person (person.key)}{@render personRow(person)}{/each}</ul>
				</section>
			{:else}
				<ul class="grid">{#each group.members as person (person.key)}{@render personRow(person)}{/each}</ul>
			{/if}
		{/if}
	{/each}
</div>
