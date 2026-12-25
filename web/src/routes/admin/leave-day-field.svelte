<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import type { AdminPageText } from './admin-types';
	import LeaveDayCountInput from './leave-day-count-input.svelte';

	type Props = {
		label: string;
		description?: string;
		days: number | null;
		text: AdminPageText['attendanceSettings'];
		disabled: boolean;
		onChange: (days: number | null) => void;
	};

	let { label, description, days, text, disabled, onChange }: Props = $props();

	const fieldID = $props.id();
</script>

<Field.Field>
	<Field.Label for={fieldID}>{label}</Field.Label>
	<LeaveDayCountInput
		id={fieldID}
		value={days}
		unit={text.dayUnit}
		{disabled}
		increaseLabel="{label} {text.increaseDays}"
		decreaseLabel="{label} {text.decreaseDays}"
		{onChange}
	/>
	{#if description}<Field.Description>{description}</Field.Description>{/if}
</Field.Field>
