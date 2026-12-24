<script lang="ts">
	import * as Field from '$lib/components/ui/field';
	import { Switch } from '$lib/components/ui/switch';

	type Props = {
		label: string;
		description?: string;
		isOn: boolean;
		disabled: boolean;
		onChange: (isOn: boolean) => void;
	};

	let { label, description, isOn, disabled, onChange }: Props = $props();

	const switchID = $props.id();
</script>

<Field.Field orientation="horizontal">
	<Field.Content>
		<Field.Label for={switchID}>{label}</Field.Label>
		{#if description}<Field.Description>{description}</Field.Description>{/if}
	</Field.Content>
	<Switch id={switchID} bind:checked={() => isOn, onChange} {disabled} />
</Field.Field>
