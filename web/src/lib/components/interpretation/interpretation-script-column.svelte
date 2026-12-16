<script lang="ts">
	import SkipForwardIcon from '@lucide/svelte/icons/skip-forward';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import { tick } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { ownLanguageNameOf, speakerNamerOf, type InterpretationLanguage, type Interpreter, type Utterance } from '$lib/interpretation/interpretation';
	import { faceTextOf } from '$lib/i18n/interpretation-text';
	import { cn } from '$lib/utils';

	type ScriptLine = {
		key: string;
		speakerName: string;
		startsRun: boolean;
		isTranslated: boolean;
		text: string;
		isPending: boolean;
		conversions: Utterance['conversions'];
	};

	let {
		language,
		interpreter,
		size = 'large',
		class: className
	}: {
		language: InterpretationLanguage;
		interpreter: Interpreter;
		size?: 'large' | 'small';
		class?: string;
	} = $props();

	const utterances = $derived(interpreter.utterances);
	const speakingKey = $derived(interpreter.speakingKey);

	const face = $derived(faceTextOf(language));
	const nameOfSpeaker = $derived(speakerNamerOf(interpreter.speakers, face));
	const lines: ScriptLine[] = $derived(utterances.map(lineOf));
	const speakingLine = $derived(lines.find((line) => line.key === speakingKey && line.isTranslated));
	const pendingLine = $derived(lines.findLast((line) => line.isPending));
	const status = $derived(statusOf());

	let scroller = $state<HTMLElement | null>(null);
	let isFollowing = $state(true);

	$effect(() => {
		void lines.map((line) => line.text).join();
		if (isFollowing) void tick().then(() => scroller?.scrollTo({ top: scroller.scrollHeight }));
	});

	function lineOf(utterance: Utterance, index: number): ScriptLine {
		const isTranslated = utterance.language !== language;
		const text = isTranslated ? utterance.translation : utterance.text;
		const previous = utterances[index - 1];
		return {
			key: utterance.key,
			speakerName: nameOfSpeaker(utterance.speakerLabel),
			startsRun: previous?.speakerLabel !== utterance.speakerLabel,
			isTranslated,
			text,
			isPending: !utterance.isFinal || text === '',
			conversions: isTranslated ? utterance.conversions : []
		};
	}

	function statusOf(): string {
		if (speakingLine) return face.speaking;
		if (!pendingLine) return '';
		return pendingLine.isTranslated ? face.translating : face.hearing;
	}

	function noteScrolling(): void {
		if (!scroller) return;
		isFollowing = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;
	}
</script>

<section lang={language} class={cn('flex min-h-0 flex-col', className)}>
	<header class={cn('flex shrink-0 items-center gap-2', size === 'large' ? 'h-12 px-5' : 'h-9 px-3')}>
		<span class={cn('font-medium', size === 'large' ? 'text-sm' : 'text-xs')}>{ownLanguageNameOf(language)}</span>
		<span class="text-muted-foreground flex items-center gap-1 text-xs">
			{#if speakingLine}<Volume2Icon class="size-3.5" aria-hidden="true" />{/if}
			{status}
		</span>
		{#if speakingLine && size === 'large'}
			<Button variant="ghost" size="sm" class="ml-auto" onclick={() => interpreter.skip()}><SkipForwardIcon />{face.skip}</Button>
		{:else if speakingLine}
			<TooltipIconButton label={face.skip} variant="ghost" size="icon-xs" class="ml-auto" onclick={() => interpreter.skip()}><SkipForwardIcon /></TooltipIconButton>
		{/if}
	</header>
	<ol bind:this={scroller} onscroll={noteScrolling} class={cn('grid min-h-0 flex-1 content-start overflow-y-auto', size === 'large' ? 'gap-1 px-2 pb-5' : 'gap-0.5 px-1 pb-2')}>
		{#if lines.length === 0}
			<li class={cn('text-muted-foreground px-3 py-8 text-center', size === 'large' ? 'text-lg' : 'text-sm')}>{face.hint}</li>
		{/if}
		{#each lines as line (line.key)}
			<li class={cn('grid', line.startsRun && lines[0]?.key !== line.key && (size === 'large' ? 'mt-3' : 'mt-1.5'))}>
				{#if line.startsRun}
					<span class={cn('text-muted-foreground font-medium', size === 'large' ? 'px-3 text-xs' : 'px-2 text-[11px]')}>{line.speakerName}</span>
				{/if}
				<button
					type="button"
					title={face.replay}
					disabled={line.isPending}
					onclick={() => interpreter.replay(line.key, language)}
					class={cn(
						'hover:bg-muted/70 grid w-full gap-1.5 rounded-md text-left transition-colors disabled:pointer-events-none',
						size === 'large' ? 'px-3 py-2' : 'px-2 py-1',
						line.key === speakingLine?.key && 'bg-muted'
					)}
				>
					<span class={cn('leading-snug', size === 'large' ? 'text-xl @3xl:text-2xl' : 'text-sm', line.isPending && 'text-muted-foreground')}>
						{#if line.text}{line.text}{:else}<span class="animate-pulse">…</span>{/if}
					</span>
					{#if line.conversions.length > 0}
						<span class="flex flex-wrap gap-1">
							{#each line.conversions as conversion (conversion.original)}
								<span class="bg-background text-muted-foreground rounded-sm border px-1.5 py-0.5 text-xs tabular-nums">{conversion.original} → {conversion.converted}</span>
							{/each}
						</span>
					{/if}
				</button>
			</li>
		{/each}
	</ol>
</section>
