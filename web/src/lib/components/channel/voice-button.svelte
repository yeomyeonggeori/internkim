<script lang="ts">
	import MicIcon from '@lucide/svelte/icons/mic';
	import SquareIcon from '@lucide/svelte/icons/square';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { ProgressRing } from '$lib/components/ui/progress-ring/index.js';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import type { VoiceInput } from '$lib/voice/voice-input.svelte';

	let { voice, label, disabled = false }: { voice: VoiceInput; label: string; disabled?: boolean } = $props();

	let button = $state<HTMLButtonElement | null>(null);
	const isBusy = $derived(voice.state === 'preparing' || voice.state === 'transcribing');
	const ringScale = $derived(1 + voice.level * 0.35);

	$effect(() => {
		if (voice.state !== 'failed' || !button) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		button.animate(
			[{ transform: 'translateX(0)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }],
			{ duration: 320, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
		);
	});

	function press(): void {
		feelHaptic('touch');
		voice.press();
	}
</script>

<button
	bind:this={button}
	type="button"
	class="voice-button"
	data-state={voice.state}
	aria-label={label}
	aria-pressed={voice.state === 'recording'}
	disabled={disabled || isBusy}
	onclick={press}
	onpointerdown={(event) => event.preventDefault()}
>
	<span class="voice-level" aria-hidden="true" style:transform="scale({ringScale})"></span>
	<span class="voice-face" aria-hidden="true">
		<span class="voice-glyph" data-shown={voice.state === 'ready' || voice.state === 'unavailable'}><MicIcon /></span>
		<span class="voice-glyph" data-shown={voice.state === 'recording'}><SquareIcon class="fill-current" /></span>
		<span class="voice-glyph" data-shown={voice.state === 'failed'}><CircleAlertIcon /></span>
		<span class="voice-glyph" data-shown={isBusy}>
			<ProgressRing value={voice.state === 'preparing' ? voice.fraction * 100 : null} class="size-(--voice-button-size,2rem)" />
		</span>
	</span>
</button>

<style>
	.voice-button {
		--voice-ease: var(--ease-out-strong);
		position: relative;
		display: inline-grid;
		place-items: center;
		width: var(--voice-button-size, 2rem);
		height: var(--voice-button-size, 2rem);
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--muted-foreground);
		transition: background-color 140ms var(--voice-ease), color 140ms var(--voice-ease);
	}

	.voice-button:hover:not(:disabled),
	.voice-button:focus-visible {
		background: var(--muted);
		color: var(--foreground);
		outline: none;
	}

	.voice-button[data-state='recording'],
	.voice-button[data-state='recording']:hover {
		background: var(--destructive-solid);
		color: white;
	}

	.voice-button[data-state='failed'] {
		background: transparent;
		color: var(--destructive);
	}

	.voice-button[data-state='preparing'],
	.voice-button[data-state='transcribing'] {
		background: transparent;
		color: var(--muted-foreground);
	}

	.voice-button:disabled:not([data-state='preparing']):not([data-state='transcribing']) {
		opacity: 0.4;
	}

	.voice-face {
		display: grid;
		place-items: center;
	}

	.voice-glyph {
		grid-area: 1 / 1;
		display: grid;
		place-items: center;
		opacity: 0;
		transform: scale(0.8);
		transition: opacity 140ms var(--voice-ease), transform 140ms var(--voice-ease);
	}

	.voice-glyph :global(svg:not([data-slot])) {
		width: 1rem;
		height: 1rem;
	}

	.voice-glyph[data-shown='true'] {
		opacity: 1;
		transform: scale(1);
	}

	.voice-level {
		position: absolute;
		inset: -3px;
		border-radius: inherit;
		corner-shape: inherit;
		border: 2px solid var(--destructive);
		opacity: 0;
		transition: opacity 140ms var(--voice-ease);
		pointer-events: none;
	}

	.voice-button[data-state='recording'] .voice-level {
		opacity: 0.35;
	}

	@media (prefers-reduced-motion: reduce) {
		.voice-glyph {
			transform: none;
		}

		.voice-level {
			transform: none !important;
		}
	}
</style>
