<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as RadioGroup from '$lib/components/ui/radio-group';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { chooseVoice, spokenAudioOf, type Voice } from '$lib/voice/speech';
	import SquareIcon from '@lucide/svelte/icons/square';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import SettingsChoice from './settings-choice.svelte';
	import { speechVoiceRead } from './settings-reads';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const voices: { voice: Voice; label: () => string }[] = [
		{ voice: 'F1', label: () => text.voice.female },
		{ voice: 'M2', label: () => text.voice.male }
	];

	let chosen = $state<Voice | undefined>(speechVoiceRead.value);
	let previewing = $state<Voice | null>(null);
	let player: HTMLAudioElement | null = null;

	$effect(() => {
		void speechVoiceRead.refresh().then((voice) => (chosen = voice));
		return stopPreview;
	});

	async function choose(voice: string): Promise<void> {
		const previous = chosen;
		if (voice !== 'M2' && voice !== 'F1') return;
		chosen = voice;
		try {
			speechVoiceRead.remember((await chooseVoice(voice)).voice);
		} catch {
			chosen = previous;
			toast.error(text.voice.saveFailed);
		}
	}

	async function preview(voice: Voice): Promise<void> {
		if (previewing === voice) return stopPreview();
		stopPreview();
		previewing = voice;
		try {
			const audio = await spokenAudioOf(text.voice.sample, voice);
			if (!audio || previewing !== voice) return;
			const address = URL.createObjectURL(audio);
			player = new Audio(address);
			player.onended = () => {
				URL.revokeObjectURL(address);
				if (previewing === voice) previewing = null;
			};
			await player.play();
		} catch {
			previewing = null;
			toast.error(text.voice.previewFailed);
		}
	}

	function stopPreview(): void {
		player?.pause();
		player = null;
		previewing = null;
	}
</script>

<SettingsBlock title={text.voice.title} description={text.voice.description}>
	<RadioGroup.Root bind:value={() => chosen ?? '', (voice) => void choose(voice)} aria-label={text.voice.title} disabled={!chosen} class="gap-0 divide-y">
		{#each voices as option (option.voice)}
			<SettingsChoice value={option.voice} title={option.label()}>
				{#snippet control()}
					<Button
						variant="outline"
						aria-label={(previewing === option.voice ? text.voice.stopNamed : text.voice.previewNamed).replace('{voice}', option.label())}
						onclick={() => preview(option.voice)}
					>
						{#if previewing === option.voice}<SquareIcon class="fill-current" />{text.voice.stop}{:else}<Volume2Icon />{text.voice.preview}{/if}
					</Button>
				{/snippet}
			</SettingsChoice>
		{/each}
	</RadioGroup.Root>
</SettingsBlock>
