<script lang="ts">
	import type { Interpreter } from '$lib/interpretation/interpretation';
	import { cn } from '$lib/utils';
	import InterpretationScriptColumn from './interpretation-script-column.svelte';

	let {
		interpreter,
		layout,
		size = 'large',
		class: className
	}: {
		interpreter: Interpreter;
		layout: 'facing' | 'side-by-side';
		size?: 'large' | 'small';
		class?: string;
	} = $props();

	const [firstLanguage, secondLanguage] = $derived(interpreter.settings.languages);
</script>

<div class={cn('grid min-h-0', layout === 'facing' ? 'grid-rows-2 @3xl:grid-cols-2 @3xl:grid-rows-1' : 'grid-cols-2', className)}>
	<InterpretationScriptColumn language={secondLanguage} {interpreter} {size} class={cn(layout === 'facing' && '@max-3xl:rotate-180')} />
	<InterpretationScriptColumn language={firstLanguage} {interpreter} {size} class={cn(layout === 'facing' ? '@max-3xl:border-t @3xl:border-l' : 'border-l')} />
</div>
