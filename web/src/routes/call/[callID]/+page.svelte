<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';
	import LinkIcon from '@lucide/svelte/icons/link';
	import MicIcon from '@lucide/svelte/icons/mic';
	import MicOffIcon from '@lucide/svelte/icons/mic-off';
	import PhoneOffIcon from '@lucide/svelte/icons/phone-off';
	import VideoIcon from '@lucide/svelte/icons/video';
	import VideoOffIcon from '@lucide/svelte/icons/video-off';
	import { Button } from '$lib/components/ui/button';
	import * as Empty from '$lib/components/ui/empty';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { CallRefused } from '$lib/calls/call-api';
	import { CallConnection } from '$lib/calls/call-connection.svelte';
	import { companyPathOf, companySlugOf } from '$lib/company-path';
	import { callText } from '$lib/i18n/call-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import CallTile from './call-tile.svelte';

	type Refusal = 'missing' | 'unpaid' | 'unconfigured';

	const text = createPageText(callText);
	const connection = new CallConnection(page.params.callID ?? '');
	const refusalOfStatus: Record<number, Refusal> = { 402: 'unpaid', 404: 'missing', 503: 'unconfigured' };

	let refusal = $state<Refusal | null>(null);
	let hasOpenedDevices = $state(false);

	const myName = $derived(connection.participants.find((participant) => participant.sessionID === connection.sessionID)?.name ?? '');
	const tileCount = $derived(connection.others.length + 1);
	const gridColumns = $derived(
		tileCount === 1
			? 'max-w-3xl grid-cols-1'
			: tileCount <= 4
				? 'max-w-5xl grid-cols-1 sm:grid-cols-2'
				: tileCount <= 9
					? 'max-w-6xl grid-cols-2 lg:grid-cols-3'
					: 'max-w-7xl grid-cols-3 lg:grid-cols-4'
	);
	const peopleInTheCall = $derived(connection.participants.map((participant) => participant.name).filter(Boolean));

	onMount(() => {
		void connection.openDevices().then(() => (hasOpenedDevices = true));
		void connection.refresh().catch(noteFailure);
		connection.watch();
		const leaveAsThePageCloses = () => connection.leaveAsThePageCloses();
		window.addEventListener('pagehide', leaveAsThePageCloses);
		return () => {
			window.removeEventListener('pagehide', leaveAsThePageCloses);
			void connection.leave().catch(console.warn);
		};
	});

	function noteFailure(failure: unknown): void {
		const known = failure instanceof CallRefused ? refusalOfStatus[failure.status] : undefined;
		if (known) {
			refusal = known;
			return;
		}
		console.warn('the call failed', failure);
		toast.error(text.joinFailed);
	}

	async function join(): Promise<void> {
		await connection.join().catch(noteFailure);
	}

	async function leave(): Promise<void> {
		await connection.leave().catch(console.warn);
	}

	function goBack(): void {
		if (history.length > 1) history.back();
		else void goto(companyPathOf(companySlugOf(page.url.pathname), '/messenger'));
	}

	async function copyLink(): Promise<void> {
		await navigator.clipboard.writeText(page.url.href);
		toast.success(text.linkCopied);
	}
</script>

<svelte:head>
	<title>{text.title}</title>
</svelte:head>

{#snippet deviceControls()}
	<TooltipIconButton
		label={connection.isMicrophoneOn ? text.turnMicrophoneOff : text.turnMicrophoneOn}
		side="top"
		variant={connection.isMicrophoneOn ? 'secondary' : 'destructive'}
		size="icon-lg"
		onclick={() => void connection.setMicrophone(!connection.isMicrophoneOn)}
	>
		{#if connection.isMicrophoneOn}<MicIcon />{:else}<MicOffIcon />{/if}
	</TooltipIconButton>
	<TooltipIconButton
		label={connection.isCameraOn ? text.turnCameraOff : text.turnCameraOn}
		side="top"
		variant={connection.isCameraOn ? 'secondary' : 'destructive'}
		size="icon-lg"
		onclick={() => void connection.setCamera(!connection.isCameraOn)}
	>
		{#if connection.isCameraOn}<VideoIcon />{:else}<VideoOffIcon />{/if}
	</TooltipIconButton>
{/snippet}

{#snippet refusalNotice(title: string, description: string)}
	<Empty.Root>
		<Empty.Header>
			<Empty.Media variant="icon"><VideoOffIcon /></Empty.Media>
			<Empty.Title>{title}</Empty.Title>
			{#if description}<Empty.Description>{description}</Empty.Description>{/if}
		</Empty.Header>
		<Empty.Content>
			<Button variant="outline" onclick={goBack}><ArrowLeftIcon />{text.back}</Button>
		</Empty.Content>
	</Empty.Root>
{/snippet}

<main class="bg-background flex min-h-dvh flex-col">
	{#if refusal === 'missing'}
		{@render refusalNotice(text.missingTitle, text.missingDescription)}
	{:else if refusal === 'unpaid'}
		{@render refusalNotice(text.unpaidTitle, text.unpaidDescription)}
	{:else if refusal === 'unconfigured'}
		{@render refusalNotice(text.unconfiguredTitle, '')}
	{:else if connection.phase === 'left'}
		<Empty.Root>
			<Empty.Header>
				<Empty.Media variant="icon"><PhoneOffIcon /></Empty.Media>
				<Empty.Title>{text.leftTitle}</Empty.Title>
			</Empty.Header>
			<Empty.Content class="flex-row justify-center">
				<Button variant="outline" onclick={goBack}><ArrowLeftIcon />{text.back}</Button>
				<Button onclick={() => location.reload()}>{text.rejoin}</Button>
			</Empty.Content>
		</Empty.Root>
	{:else if connection.phase === 'joined'}
		<div class="flex flex-1 items-center justify-center p-3 sm:p-6">
			<div class={['grid w-full gap-3', gridColumns]}>
				<CallTile
					name={myName ? `${myName} (${text.you})` : text.you}
					video={connection.localVideo}
					isMicrophoneOn={connection.isMicrophoneOn}
					isMirrored
				/>
				{#each connection.others as participant (participant.sessionID)}
					{@const media = connection.received.get(participant.sessionID)}
					<CallTile
						name={participant.name}
						memberID={participant.memberID}
						video={participant.isCameraOn ? (media?.video ?? null) : null}
						audio={media?.audio ?? null}
						isMicrophoneOn={participant.isMicrophoneOn}
					/>
				{/each}
			</div>
		</div>
		<footer class="flex items-center justify-center gap-2 border-t p-3">
			{@render deviceControls()}
			<TooltipIconButton label={text.copyLink} side="top" variant="secondary" size="icon-lg" onclick={copyLink}>
				<LinkIcon />
			</TooltipIconButton>
			<Button variant="destructive" size="lg" onclick={leave}><PhoneOffIcon />{text.leave}</Button>
		</footer>
	{:else}
		<div class="flex flex-1 flex-col items-center justify-center gap-8 p-6 md:flex-row">
			<div class="flex w-full max-w-xl flex-col gap-3">
				<CallTile name={text.you} video={connection.localVideo} isMicrophoneOn={connection.isMicrophoneOn} isMirrored />
				<div class="flex justify-center gap-2">{@render deviceControls()}</div>
				{#if hasOpenedDevices && !connection.isMicrophoneOn && !connection.isCameraOn}
					<p class="text-muted-foreground text-center text-sm">{text.noDevices}</p>
				{/if}
			</div>
			<div class="flex flex-col items-center gap-3 text-center md:items-start md:text-left">
				<h1 class="text-xl font-semibold">{text.readyTitle}</h1>
				<p class="text-muted-foreground text-sm">
					{peopleInTheCall.length > 0 ? text.peopleIn.replace('{names}', peopleInTheCall.join(', ')) : text.nobodyYet}
				</p>
				<div class="flex gap-2">
					<Button variant="outline" onclick={goBack}><ArrowLeftIcon />{text.back}</Button>
					<Button onclick={join} disabled={connection.phase === 'joining'}>
						<VideoIcon />{connection.phase === 'joining' ? text.joining : text.join}
					</Button>
				</div>
			</div>
		</div>
	{/if}
</main>
