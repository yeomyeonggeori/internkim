<script lang="ts">
	import ArrowLeftRightIcon from '@lucide/svelte/icons/arrow-left-right';
	import { untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Field from '$lib/components/ui/field';
	import * as Select from '$lib/components/ui/select';
	import { Switch } from '$lib/components/ui/switch';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import {
		interpretationLanguages,
		interpretationModes,
		interpretationTones,
		isInterpretationLanguage,
		languageNameOf,
		rateLineOf,
		type ExchangeRateSnapshot,
		type InterpretationLanguage,
		type InterpretationMode,
		type Interpreter,
		type InterpretationTone
	} from '$lib/interpretation/interpretation';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';

	type RateState = 'ready' | 'loading' | 'failed';

	let { interpreter, onClose }: { interpreter: Interpreter; onClose: () => void } = $props();

	const text = createPageText(interpretationText);
	const fieldID = $props.id();
	const initial = untrack(() => interpreter.settings);

	let isTranscribing = $state(initial.isTranscribing);
	let mode = $state<InterpretationMode>(initial.mode);
	let firstLanguage = $state<InterpretationLanguage>(initial.languages[0]);
	let secondLanguage = $state<InterpretationLanguage>(initial.languages[1]);
	let tone = $state<InterpretationTone>(initial.tone);
	let exchangeRate = $state<ExchangeRateSnapshot | null>(initial.exchangeRate);
	let isConverting = $state(initial.exchangeRate !== null);
	let base = $state(initial.exchangeRate?.base ?? 'KRW');
	let quote = $state(initial.exchangeRate?.quote ?? 'USD');
	let rateState = $state<RateState>('ready');

	const nameOf = (language: string) => languageNameOf(language, currentLocale.value);
	const canConvert = $derived(isTranscribing && mode === 'consecutive');
	const rateLine = $derived(exchangeRate ? rateLineOf(exchangeRate, text.rateLine, currentLocale.value) : '');

	function chooseMode(value: string): void {
		const chosen = interpretationModes.find((candidate) => candidate === value);
		if (chosen) mode = chosen;
	}

	function chooseLanguage(position: 'first' | 'second', value: string): void {
		if (!isInterpretationLanguage(value)) return;
		if (position === 'first') firstLanguage = value;
		else secondLanguage = value;
	}

	function swapLanguages(): void {
		[firstLanguage, secondLanguage] = [secondLanguage, firstLanguage];
	}

	async function refreshRate(): Promise<void> {
		rateState = 'loading';
		try {
			exchangeRate = await interpreter.loadExchangeRate(base, quote);
			rateState = 'ready';
		} catch (failure) {
			console.warn('the exchange rate did not load', failure);
			exchangeRate = null;
			rateState = 'failed';
		}
	}

	function chooseCurrency(position: 'base' | 'quote', value: string): void {
		if (position === 'base') base = value;
		else quote = value;
		void refreshRate();
	}

	function setConverting(isOn: boolean): void {
		isConverting = isOn;
		if (isOn && !exchangeRate) void refreshRate();
	}

	function apply(): void {
		onClose();
		interpreter.applySettings({
			isTranscribing,
			mode,
			languages: [firstLanguage, secondLanguage],
			tone,
			exchangeRate: canConvert && isConverting ? exchangeRate : null
		});
	}
</script>

{#snippet languageSelect(position: 'first' | 'second', value: InterpretationLanguage)}
	<Select.Root type="single" {value} onValueChange={(chosen) => chooseLanguage(position, chosen)}>
		<Select.Trigger class="w-full">{nameOf(value)}</Select.Trigger>
		<Select.Content>
			{#each interpretationLanguages as language (language)}
				<Select.Item value={language} label={nameOf(language)}>{nameOf(language)}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

{#snippet currencySelect(position: 'base' | 'quote', value: string, label: string)}
	<Select.Root type="single" {value} onValueChange={(chosen) => chooseCurrency(position, chosen)}>
		<Select.Trigger class="w-full" aria-label={label}>{value}</Select.Trigger>
		<Select.Content>
			{#each interpreter.currencies as currency (currency.code)}
				<Select.Item value={currency.code} label={currency.code}>
					<span class="w-10 font-medium">{currency.code}</span><span class="text-muted-foreground">{currency.name}</span>
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

<div class="grid gap-6">
	<Field.Field>
		<div class="flex items-center justify-between gap-3">
			<Field.Label for="{fieldID}-transcript">{text.transcriptLabel}</Field.Label>
			<Switch id="{fieldID}-transcript" bind:checked={isTranscribing} />
		</div>
		<Field.Description>{isTranscribing ? text.transcriptOn : text.transcriptOff}</Field.Description>
	</Field.Field>

	{#if isTranscribing}
	<Field.Field>
		<Field.Label>{text.modeLabel}</Field.Label>
		<ToggleGroup.Root type="single" variant="outline" class="w-full" value={mode} onValueChange={chooseMode}>
			{#each interpretationModes as candidate (candidate)}
				<ToggleGroup.Item value={candidate} class="flex-1">{text.modes[candidate]}</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
		<Field.Description>{text.modeDescriptions[mode]}</Field.Description>
	</Field.Field>
	{/if}

	{#if isTranscribing && mode !== 'off'}
		<Field.Field>
			<Field.Label>{text.languagesLabel}</Field.Label>
			<div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
				{@render languageSelect('first', firstLanguage)}
				<TooltipIconButton label={text.swapLanguages} variant="ghost" size="icon" onclick={swapLanguages}>
					<ArrowLeftRightIcon />
				</TooltipIconButton>
				{@render languageSelect('second', secondLanguage)}
			</div>
		</Field.Field>

		<Field.Field>
			<Field.Label>{text.toneLabel}</Field.Label>
			<ToggleGroup.Root
				type="single"
				variant="outline"
				class="w-full"
				value={tone}
				onValueChange={(chosen) => {
					const picked = interpretationTones.find((candidate) => candidate === chosen);
					if (picked) tone = picked;
				}}
			>
				{#each interpretationTones as candidate (candidate)}
					<ToggleGroup.Item value={candidate} class="flex-1">{text.tones[candidate]}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		</Field.Field>
	{/if}

	{#if canConvert}
		<Field.Field>
			<div class="flex items-center justify-between gap-3">
				<Field.Label for="{fieldID}-convert">{text.currencyLabel}</Field.Label>
				<Switch id="{fieldID}-convert" checked={isConverting} onCheckedChange={setConverting} />
			</div>
			<Field.Description>{text.currencyDescription}</Field.Description>
			{#if isConverting}
				<div class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
					{@render currencySelect('base', base, text.currencyFrom)}
					<ArrowLeftRightIcon class="text-muted-foreground mx-2 size-4" aria-hidden="true" />
					{@render currencySelect('quote', quote, text.currencyTo)}
				</div>
				<p class="text-muted-foreground text-xs tabular-nums" aria-live="polite">
					{#if rateState === 'loading'}{text.currencyLoading}{:else if rateState === 'failed'}<span class="text-destructive">{text.currencyFailed}</span>{:else}{rateLine}{/if}
				</p>
			{/if}
		</Field.Field>
	{/if}

	<div class="flex justify-end gap-2">
		<Button variant="ghost" onclick={onClose}>{text.cancel}</Button>
		<Button onclick={apply} disabled={canConvert && isConverting && rateState !== 'ready'}>{text.apply}</Button>
	</div>
</div>
