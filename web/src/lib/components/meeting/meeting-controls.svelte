<script lang="ts">
	import CaptionsIcon from '@lucide/svelte/icons/captions';
	import CaptionsOffIcon from '@lucide/svelte/icons/captions-off';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import LinkIcon from '@lucide/svelte/icons/link';
	import MicIcon from '@lucide/svelte/icons/mic';
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import PhoneOffIcon from '@lucide/svelte/icons/phone-off';
	import ScrollTextIcon from '@lucide/svelte/icons/scroll-text';
	import UsersIcon from '@lucide/svelte/icons/users';
	import VideoIcon from '@lucide/svelte/icons/video';
	import VideoOffIcon from '@lucide/svelte/icons/video-off';
	import type { Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import type { MeetingPanel, OngoingMeeting } from '$lib/meetings/meeting-view';
	import { meetingText } from '$lib/i18n/meeting-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	let {
		meeting,
		hasAgent,
		areCaptionsOn,
		isInterpreting,
		panel,
		peopleCount,
		summary,
		onCaptionsChange,
		onOpenInterpretation,
		onPanelChange
	}: {
		meeting: OngoingMeeting;
		hasAgent: boolean;
		areCaptionsOn: boolean;
		isInterpreting: boolean;
		panel: MeetingPanel | null;
		peopleCount: number;
		summary: Snippet;
		onCaptionsChange: (isOn: boolean) => void;
		onOpenInterpretation: () => void;
		onPanelChange: (panel: MeetingPanel | null) => void;
	} = $props();

	const text = createPageText(meetingText);
	const togglePanel = (next: MeetingPanel) => onPanelChange(panel === next ? null : next);
</script>

<footer class="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-4">
	<div class="text-muted-foreground hidden min-w-0 items-center gap-2 text-sm @3xl:flex">{@render summary()}</div>
	<div class="col-start-2 flex items-center gap-2">
		<TooltipIconButton
			label={meeting.isMicrophoneOn ? text.turnMicrophoneOff : text.turnMicrophoneOn}
			side="top"
			variant={meeting.isMicrophoneOn ? 'secondary' : 'destructive'}
			size="icon-lg"
			onclick={() => meeting.setMicrophone(!meeting.isMicrophoneOn)}
		>
			{#if meeting.isMicrophoneOn}<MicIcon />{:else}<MicOffIcon />{/if}
		</TooltipIconButton>
		<TooltipIconButton
			label={meeting.isCameraOn ? text.turnCameraOff : text.turnCameraOn}
			side="top"
			variant={meeting.isCameraOn ? 'secondary' : 'destructive'}
			size="icon-lg"
			onclick={() => meeting.setCamera(!meeting.isCameraOn)}
		>
			{#if meeting.isCameraOn}<VideoIcon />{:else}<VideoOffIcon />{/if}
		</TooltipIconButton>
		{#if hasAgent}
			<TooltipIconButton
				label={areCaptionsOn ? text.turnCaptionsOff : text.turnCaptionsOn}
				side="top"
				variant={areCaptionsOn ? 'default' : 'secondary'}
				size="icon-lg"
				onclick={() => onCaptionsChange(!areCaptionsOn)}
			>
				{#if areCaptionsOn}<CaptionsIcon />{:else}<CaptionsOffIcon />{/if}
			</TooltipIconButton>
			<TooltipIconButton
				label={text.interpretation}
				side="top"
				variant={isInterpreting ? 'default' : 'secondary'}
				size="icon-lg"
				class="@max-3xl:hidden"
				onclick={onOpenInterpretation}
			>
				<LanguagesIcon />
			</TooltipIconButton>
		{/if}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="secondary" size="icon-lg" class="@3xl:hidden" aria-label={text.more}><EllipsisIcon /></Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="center" side="top">
				{#if hasAgent}
					<DropdownMenu.Item onclick={onOpenInterpretation}><LanguagesIcon />{text.interpretation}</DropdownMenu.Item>
					<DropdownMenu.Item onclick={() => togglePanel('transcript')}><ScrollTextIcon />{text.transcript}</DropdownMenu.Item>
				{/if}
				<DropdownMenu.Item onclick={() => togglePanel('people')}><UsersIcon />{text.people}</DropdownMenu.Item>
				<DropdownMenu.Item onclick={() => meeting.copyLink()}><LinkIcon />{text.copyLink}</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
		<Button variant="destructive" size="lg" class="ml-2" onclick={() => meeting.leave()}><PhoneOffIcon />{text.leave}</Button>
	</div>
	<div class="hidden items-center justify-end gap-1 @3xl:flex">
		{#if hasAgent}
			<TooltipIconButton label={text.transcript} side="top" variant={panel === 'transcript' ? 'secondary' : 'ghost'} size="icon-lg" onclick={() => togglePanel('transcript')}>
				<ScrollTextIcon />
			</TooltipIconButton>
		{/if}
		<Button variant={panel === 'people' ? 'secondary' : 'ghost'} size="lg" aria-label={text.people} onclick={() => togglePanel('people')}>
			<UsersIcon /><span class="tabular-nums">{peopleCount}</span>
		</Button>
		<TooltipIconButton label={text.copyLink} side="top" variant="ghost" size="icon-lg" onclick={() => meeting.copyLink()}>
			<LinkIcon />
		</TooltipIconButton>
	</div>
</footer>
