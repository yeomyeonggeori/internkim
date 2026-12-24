<script lang="ts" generics="Value extends string">
	import * as Field from '$lib/components/ui/field';
	import * as Select from '$lib/components/ui/select';

	type Option = { value: Value; label: string; isUnavailable?: boolean };

	type Props = {
		label: string;
		value: Value;
		options: Option[];
		disabled: boolean;
		onChange: (value: Value) => void;
	};

	let { label, value, options, disabled, onChange }: Props = $props();

	const fieldID = $props.id();
	const shownLabel = $derived(options.find((option) => option.value === value)?.label ?? '');

	function choose(chosen: string): void {
		const option = options.find((candidate) => candidate.value === chosen);
		if (option) onChange(option.value);
	}
</script>

<Field.Field>
	<Field.Label for={fieldID}>{label}</Field.Label>
	<Select.Root type="single" bind:value={() => value, choose} {disabled}>
		<Select.Trigger id={fieldID} class="w-full">{shownLabel}</Select.Trigger>
		<Select.Content>
			<Select.Group>
				{#each options as option (option.value)}
					<Select.Item value={option.value} disabled={option.isUnavailable}>{option.label}</Select.Item>
				{/each}
			</Select.Group>
		</Select.Content>
	</Select.Root>
</Field.Field>
