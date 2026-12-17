<script lang="ts">
	import AudioLinesIcon from '@lucide/svelte/icons/audio-lines';
	import EarOffIcon from '@lucide/svelte/icons/ear-off';
	import LanguagesIcon from '@lucide/svelte/icons/languages';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import PersonAvatar from '$lib/components/person-avatar.svelte';
	import type { AgentActivity } from '$lib/interpretation/interpretation';
	import { interpretationText } from '$lib/i18n/interpretation-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';

	let { activity, class: className }: { activity: AgentActivity; class?: string } = $props();

	const text = createPageText(interpretationText);
	const icons = { resting: EarOffIcon, listening: AudioLinesIcon, translating: LanguagesIcon, speaking: Volume2Icon };
	const Icon = $derived(icons[activity]);
</script>

<div class={cn('flex items-center gap-2', className)}>
	<span class="relative">
		<PersonAvatar name={text.agentName} seed="internkim" class="size-6" />
		<span aria-hidden="true" class="bg-destructive ring-background absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2"></span>
	</span>
	<span class="text-sm font-medium">{text.agentName}</span>
	<span class={cn('flex items-center gap-1 text-xs', activity === 'listening' || activity === 'resting' ? 'text-muted-foreground' : 'text-foreground')}>
		<Icon class="size-3.5" aria-hidden="true" />
		{text.activities[activity]}
	</span>
</div>
