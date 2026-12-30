<script lang="ts">
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import CheckIcon from '@lucide/svelte/icons/check';
	import XIcon from '@lucide/svelte/icons/x';
	import { Spinner } from '$lib/components/ui/spinner';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import type { VoiceInput } from '$lib/voice/voice-input.svelte';

	let { voice, sendsAtOnce, class: className = '' }: { voice: VoiceInput; sendsAtOnce: boolean; class?: string } = $props();

	const barPitchPixels = 4;
	const text = createPageText(channelText);
	let waveWidth = $state(0);
	let wordsRoom = $state(0);
	let wordsWidth = $state(0);
	const isTranscribing = $derived(voice.state === 'transcribing');
	const barCount = $derived(Math.floor(waveWidth / barPitchPixels));
	const levels = $derived(voice.levels ?? []);
	const bars = $derived(Array.from({ length: barCount }, (_, index) => levels[levels.length - barCount + index] ?? 0));
	const elapsed = $derived(`${Math.floor(voice.seconds / 60)}:${String(voice.seconds % 60).padStart(2, '0')}`);

	function finish(): void {
		feelHaptic('touch');
		voice.finish();
	}

	function cancel(): void {
		feelHaptic('touch');
		voice.cancel();
	}

	function cancelOnEscape(event: KeyboardEvent): void {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		voice.cancel();
	}

	function heightOf(level: number): number {
		return Math.max(0.12, Math.min(1, Math.sqrt(level) * 1.05));
	}
</script>

<svelte:window onkeydown={cancelOnEscape} />

<div class={['voice-recording', className]} role="group" aria-label={text.voiceRecording} data-state={voice.state}>
	<button type="button" class="voice-cancel" aria-label={text.cancelVoiceRecording} disabled={isTranscribing} onclick={cancel}><XIcon /></button>
	{#if voice.words}
		<div class="voice-words" aria-hidden="true" data-cut={wordsWidth > wordsRoom} bind:clientWidth={wordsRoom}>
			<div bind:clientWidth={wordsWidth}>{voice.words}</div>
		</div>
	{:else if voice.levels}
		<div class="voice-wave" aria-hidden="true" bind:clientWidth={waveWidth}>
			{#each bars as level, index (index)}
				<span style:transform="scaleY({heightOf(level)})"></span>
			{/each}
		</div>
	{:else}
		<span class="voice-listening">{isTranscribing ? '' : text.voiceListening}</span>
	{/if}
	<span class="voice-time" role={isTranscribing ? 'status' : 'timer'}>{isTranscribing && !voice.words ? text.voiceTranscribing : elapsed}</span>
	<button type="button" class="voice-finish" aria-label={text.finishVoiceRecording} disabled={isTranscribing} onclick={finish}>
		{#if isTranscribing}<Spinner />{:else if sendsAtOnce}<ArrowUpIcon />{:else}<CheckIcon />{/if}
	</button>
</div>

<style>
	.voice-recording {
		position: absolute;
		z-index: 10;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		border-radius: inherit;
		corner-shape: inherit;
		background: color-mix(in srgb, var(--muted) 65%, var(--background));
		opacity: 1;
		transition: opacity 140ms var(--ease-out-strong);
	}

	@starting-style {
		.voice-recording {
			opacity: 0;
		}
	}

	button {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: var(--voice-button-size, 2rem);
		height: var(--voice-button-size, 2rem);
		border-radius: 9999px;
		corner-shape: round;
		outline: none;
		transition: background-color 140ms var(--ease-out-strong), color 140ms var(--ease-out-strong), scale 100ms var(--ease-out-strong);
	}

	button:active:not(:disabled) {
		scale: 0.94;
	}

	button:focus-visible {
		box-shadow: 0 0 0 2px var(--ring);
	}

	button :global(svg) {
		width: 1rem;
		height: 1rem;
	}

	.voice-cancel {
		color: var(--muted-foreground);
	}

	.voice-cancel:hover:not(:disabled) {
		background: color-mix(in srgb, var(--foreground) 6%, transparent);
		color: var(--foreground);
	}

	.voice-cancel:disabled {
		opacity: 0.4;
	}

	.voice-finish {
		background: var(--primary);
		color: var(--primary-foreground);
	}

	.voice-wave {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: flex-end;
		gap: 2px;
		min-width: 0;
		height: 1.25rem;
		overflow: hidden;
		mask-image: linear-gradient(to right, transparent, black 2rem);
		transition: opacity 200ms var(--ease-out-strong);
	}

	.voice-wave span {
		flex-shrink: 0;
		width: 2px;
		height: 100%;
		border-radius: 1px;
		background: var(--foreground);
		transition: transform 60ms linear;
	}

	.voice-listening {
		flex: 1;
		color: var(--muted-foreground);
	}

	.voice-words {
		display: flex;
		flex: 1;
		justify-content: flex-end;
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
	}

	.voice-words[data-cut='true'] {
		mask-image: linear-gradient(to right, transparent, black 2rem);
	}

	.voice-words div {
		flex-shrink: 0;
		margin-right: auto;
	}

	.voice-recording[data-state='transcribing'] .voice-wave {
		opacity: 0.35;
	}

	.voice-time {
		flex-shrink: 0;
		color: var(--muted-foreground);
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
	}
</style>
