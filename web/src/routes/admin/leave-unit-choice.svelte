<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import type { AdminPageText, LeaveAllowedUnit } from './admin-types';
	import { leaveAllowedUnits, leaveUnitsWith } from './attendance-leave-policy-model';
	import { leaveUnitLabel } from './leave-type-labels';

	type Props = {
		units: LeaveAllowedUnit[];
		text: AdminPageText['attendanceSettings'];
		disabled: boolean;
		invalid: boolean;
		onChange: (units: LeaveAllowedUnit[]) => void;
	};

	let { units, text, disabled, invalid, onChange }: Props = $props();

	const labelID = $props.id();

	function choose(chosen: string[]): void {
		const pressed = leaveAllowedUnits.find((unit) => chosen.includes(unit) !== units.includes(unit));
		if (pressed) onChange(leaveUnitsWith(units, pressed, chosen.includes(pressed)));
	}
</script>

<Field.Field data-invalid={invalid}>
	<Field.Label id={labelID}>{text.allowedUnits}</Field.Label>
	<ToggleGroup.Root
		type="multiple"
		variant="outline"
		spacing={1.5}
		aria-labelledby={labelID}
		bind:value={() => units, choose}
		{disabled}
		class="flex-wrap justify-start"
	>
		{#each leaveAllowedUnits as unit (unit)}
			<ToggleGroup.Item value={unit}>{leaveUnitLabel(unit, text)}</ToggleGroup.Item>
		{/each}
	</ToggleGroup.Root>
	<Field.Description>{text.allowedUnitsDescription}</Field.Description>
</Field.Field>
