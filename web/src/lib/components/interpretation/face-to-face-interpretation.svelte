<script lang="ts">
	import Settings2Icon from '@lucide/svelte/icons/settings-2';
	import { Button } from '$lib/components/ui/button';
	import TooltipIconButton from '$lib/components/tooltip-icon-button.svelte';
	import { rateLineOf, type Interpreter } from '$lib/interpretation/interpretation';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import AgentPresence from './agent-presence.svelte';
	import InterpretationScript from './interpretation-script.svelte';
	import InterpretationSettingsSheet from './interpretation-settings-sheet.svelte';

	let { interpreter, onEnd }: { interpreter: Interpreter; onEnd: () => void } = $props();

	const text = createPageText(interpretationText);
	const exchangeRate = $derived(interpreter.settings.exchangeRate);
	const rateLine = $derived(exchangeRate ? rateLineOf(exchangeRate, text.rateLine, currentLocale.value) : '');

	let isSettingsOpen = $state(false);
</script>

<div class="bg-background text-foreground @container flex h-full min-h-0 w-full flex-col">
	<InterpretationScript {interpreter} layout="facing" class="min-h-0 flex-1" />
	<footer class="flex h-14 shrink-0 items-center gap-3 border-t px-4">
		<AgentPresence activity={interpreter.activity} />
		{#if rateLine}
			<span class="text-muted-foreground hidden truncate text-xs tabular-nums @lg:inline">{rateLine}</span>
		{/if}
		<div class="ml-auto flex items-center gap-1">
			<TooltipIconButton label={text.openSettings} side="top" variant="ghost" size="icon" onclick={() => (isSettingsOpen = true)}>
				<Settings2Icon />
			</TooltipIconButton>
			<Button variant="outline" onclick={onEnd}>{text.end}</Button>
		</div>
	</footer>
</div>

<InterpretationSettingsSheet {interpreter} bind:open={isSettingsOpen} />
