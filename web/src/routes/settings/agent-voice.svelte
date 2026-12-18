<script lang="ts">
	import * as Card from '$lib/components/ui/card';
	import * as Field from '$lib/components/ui/field';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import PlayIcon from '@lucide/svelte/icons/play';
	import SquareIcon from '@lucide/svelte/icons/square';
	import { toast } from 'svelte-sonner';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { chooseVoice, spokenAudioOf, type Voice } from '$lib/voice/speech';
	import { speechVoiceRead } from './settings-reads';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);
	const voices: { voice: Voice; label: () => string }[] = [
		{ voice: 'M2', label: () => text.voice.male },
		{ voice: 'F1', label: () => text.voice.female }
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

<Card.Root>
	<Card.Header>
		<Card.Title>{text.voice.title}</Card.Title>
		<Card.Description>{text.voice.description}</Card.Description>
	</Card.Header>
	<Card.Content>
		<Field.Field>
			{#if chosen}
				<ToggleGroup.Root type="single" value={chosen} onValueChange={choose} variant="outline" spacing={2} aria-label={text.voice.title} class="justify-start">
					{#each voices as option (option.voice)}
						<ToggleGroup.Item value={option.voice}>{option.label()}</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
				<div class="flex gap-2">
					{#each voices as option (option.voice)}
						<Button type="button" variant="ghost" size="sm" onclick={() => preview(option.voice)}>
							{#if previewing === option.voice}<SquareIcon class="fill-current" />{:else}<PlayIcon />{/if}
							{text.voice.preview} · {option.label()}
						</Button>
					{/each}
				</div>
			{:else}
				<Skeleton aria-hidden="true" class="h-9 w-40" />
			{/if}
		</Field.Field>
	</Card.Content>
</Card.Root>
