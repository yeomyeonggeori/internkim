<script lang="ts">
	import * as Sheet from '$lib/components/ui/sheet';
	import type { Interpreter } from '$lib/interpretation/interpretation';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import InterpretationSettings from './interpretation-settings.svelte';

	let { interpreter, open = $bindable(false), class: className = '' }: { interpreter: Interpreter; open?: boolean; class?: string } = $props();

	const text = createPageText(interpretationText);
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class={className}>
		<Sheet.Header>
			<Sheet.Title>{text.title}</Sheet.Title>
		</Sheet.Header>
		<div class="px-4">
			{#if open}
				<InterpretationSettings {interpreter} onClose={() => (open = false)} />
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>
