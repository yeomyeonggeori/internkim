<script lang="ts">
	import * as RadioGroup from '$lib/components/ui/radio-group';
	import { isAttendanceWorkMode, type AttendanceWorkMode } from '$lib/attendance/work-mode';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsChoice from '../settings/settings-choice.svelte';
	import type { AdminPageText } from './admin-types';

	type Choice = { mode: AttendanceWorkMode; title: string; description: string };

	type Props = {
		chosen: AttendanceWorkMode | undefined;
		text: AdminPageText['workSettings'];
		disabled: boolean;
		onChange: (mode: AttendanceWorkMode) => void;
	};

	let { chosen, text, disabled, onChange }: Props = $props();

	const choices = $derived<Choice[]>([
		{ mode: 'fixed', title: text.fixed, description: text.fixedDescription },
		{ mode: 'flexible', title: text.flexible, description: text.flexibleDescription },
		{ mode: 'autonomous', title: text.autonomous, description: text.autonomousDescription }
	]);

	function choose(mode: string): void {
		if (isAttendanceWorkMode(mode)) onChange(mode);
	}
</script>

<SettingsBlock title={text.workMode} description={text.workModeDescription}>
	<RadioGroup.Root bind:value={() => chosen ?? '', choose} aria-label={text.workMode} {disabled} class="gap-0 divide-y">
		{#each choices as { mode, title, description } (mode)}
			<SettingsChoice value={mode} {title} {description} />
		{/each}
	</RadioGroup.Root>
</SettingsBlock>
