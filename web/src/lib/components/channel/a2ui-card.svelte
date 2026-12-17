<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import * as Field from '$lib/components/ui/field/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Separator } from '$lib/components/ui/separator/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import * as ToggleGroup from '$lib/components/ui/toggle-group/index.js';
	import {
		ROOT_COMPONENT_ID,
		boundPathOf,
		buttonLabelOf,
		childrenOf,
		dateInputTypeOf,
		dateInputValueOf,
		pickedValues,
		pressedButtonOf,
		selectedValuesOf,
		textOf,
		withValueAt,
		type CardComponent,
		type CardData,
		type CardSurface,
		type PlacedChild,
		type PressedButton
	} from './a2ui-card';

	let {
		surface,
		isAnswerable,
		onPress
	}: { surface: CardSurface; isAnswerable: boolean; onPress: (pressed: PressedButton) => void } = $props();

	const cardID = $props.id();
	let typed = $state.raw<CardData | undefined>(undefined);
	const data = $derived(typed ?? surface.dataModel);

	const justifyClasses: Record<string, string> = {
		start: 'justify-start',
		center: 'justify-center',
		end: 'justify-end',
		spaceBetween: 'justify-between',
		spaceAround: 'justify-around',
		spaceEvenly: 'justify-evenly',
		stretch: 'justify-stretch'
	};
	const alignClasses: Record<string, string> = {
		start: 'items-start',
		center: 'items-center',
		end: 'items-end',
		stretch: 'items-stretch'
	};
	const buttonVariants = { default: 'outline', primary: 'default', borderless: 'ghost' } as const;

	function write(pointer: string | undefined, value: unknown) {
		if (!pointer) return;
		typed = withValueAt(data, pointer, value);
	}

	function inputID(placed: PlacedChild): string {
		return `${cardID}-${placed.id}${placed.scope.replaceAll('/', '-')}`;
	}

	function grown(component: CardComponent): string | undefined {
		return component.weight === undefined ? undefined : `flex: ${component.weight} 1 0%; min-width: 0`;
	}
</script>

{#snippet node(placed: PlacedChild)}
	{@const component = surface.components.get(placed.id)}
	{#if component}
		{@render drawn(component, placed)}
	{/if}
{/snippet}

{#snippet drawn(component: CardComponent, placed: PlacedChild)}
	{#if component.component === 'Card'}
		<div class="flex flex-col rounded-xl border bg-card p-4 text-card-foreground" style={grown(component)}>
			{@render node({ id: component.child, scope: placed.scope })}
		</div>
	{:else if component.component === 'Column'}
		<div
			class={['flex flex-col gap-3', justifyClasses[component.justify ?? 'start'], alignClasses[component.align ?? 'stretch']]}
			style={grown(component)}
		>
			{#each childrenOf(component.children, data, placed.scope) as child (child.id + child.scope)}
				{@render node(child)}
			{/each}
		</div>
	{:else if component.component === 'Row'}
		<div
			class={['flex flex-wrap gap-2', justifyClasses[component.justify ?? 'start'], alignClasses[component.align ?? 'end']]}
			style={grown(component)}
		>
			{#each childrenOf(component.children, data, placed.scope) as child (child.id + child.scope)}
				{@render node(child)}
			{/each}
		</div>
	{:else if component.component === 'Text'}
		<p
			class={['break-words whitespace-pre-line', component.variant === 'caption' ? 'text-xs text-muted-foreground' : 'text-sm font-medium']}
			style={grown(component)}
		>
			{textOf(component.text, data, placed.scope)}
		</p>
	{:else if component.component === 'Divider'}
		<Separator orientation={component.axis === 'vertical' ? 'vertical' : 'horizontal'} />
	{:else if component.component === 'Button'}
		<Button
			variant={buttonVariants[component.variant ?? 'default']}
			disabled={!isAnswerable}
			style={grown(component)}
			onclick={() => onPress(pressedButtonOf(component, surface, data, placed.scope))}
		>
			{buttonLabelOf(component, surface, data, placed.scope)}
		</Button>
	{:else if component.component === 'TextField'}
		{@const id = inputID(placed)}
		{@const value = textOf(component.value, data, placed.scope)}
		{@const pointer = boundPathOf(component.value, placed.scope)}
		<Field.Field class="gap-1.5" style={grown(component)}>
			<Field.Label for={id}>{textOf(component.label, data, placed.scope)}</Field.Label>
			{#if component.variant === 'longText'}
				<Textarea
					{id}
					rows={3}
					{value}
					placeholder={textOf(component.placeholder, data, placed.scope)}
					disabled={!isAnswerable}
					oninput={(event) => write(pointer, event.currentTarget.value)}
				/>
			{:else}
				<Input
					{id}
					type={component.variant === 'number' ? 'number' : component.variant === 'obscured' ? 'password' : 'text'}
					{value}
					placeholder={textOf(component.placeholder, data, placed.scope)}
					disabled={!isAnswerable}
					oninput={(event) => write(pointer, event.currentTarget.value)}
				/>
			{/if}
		</Field.Field>
	{:else if component.component === 'DateTimeInput'}
		{@const id = inputID(placed)}
		{@const type = dateInputTypeOf(component)}
		<Field.Field class="gap-1.5" style={grown(component)}>
			{#if component.label !== undefined}
				<Field.Label for={id}>{textOf(component.label, data, placed.scope)}</Field.Label>
			{/if}
			<Input
				{id}
				{type}
				value={dateInputValueOf(textOf(component.value, data, placed.scope), type)}
				disabled={!isAnswerable}
				oninput={(event) => write(boundPathOf(component.value, placed.scope), event.currentTarget.value)}
			/>
		</Field.Field>
	{:else if component.component === 'ChoicePicker'}
		{@const selected = selectedValuesOf(component.value, data, placed.scope)}
		{@const pointer = boundPathOf(component.value, placed.scope)}
		{@const isSingle = component.variant !== 'multipleSelection'}
		<Field.Field class="gap-1.5" style={grown(component)}>
			{#if component.label !== undefined}
				<Field.Label>{textOf(component.label, data, placed.scope)}</Field.Label>
			{/if}
			{#if component.displayStyle === 'checkbox'}
				<div class="flex flex-col gap-2">
					{#each component.options as option (option.value)}
						{@const id = `${inputID(placed)}-${option.value}`}
						<div class="flex items-center gap-2">
							<Checkbox
								{id}
								checked={selected.includes(option.value)}
								disabled={!isAnswerable}
								onCheckedChange={(checked) => write(pointer, pickedValues(selected, option.value, checked, isSingle))}
							/>
							<Field.Label for={id} class="font-normal">{textOf(option.label, data, placed.scope)}</Field.Label>
						</div>
					{/each}
				</div>
			{:else if isSingle}
				<ToggleGroup.Root
					type="single"
					variant="outline"
					size="sm"
					spacing={2}
					class="flex-wrap"
					value={selected[0] ?? ''}
					disabled={!isAnswerable}
					onValueChange={(value) => write(pointer, value ? [value] : [])}
				>
					{#each component.options as option (option.value)}
						<ToggleGroup.Item value={option.value}>{textOf(option.label, data, placed.scope)}</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			{:else}
				<ToggleGroup.Root
					type="multiple"
					variant="outline"
					size="sm"
					spacing={2}
					class="flex-wrap"
					value={selected}
					disabled={!isAnswerable}
					onValueChange={(value) => write(pointer, value)}
				>
					{#each component.options as option (option.value)}
						<ToggleGroup.Item value={option.value}>{textOf(option.label, data, placed.scope)}</ToggleGroup.Item>
					{/each}
				</ToggleGroup.Root>
			{/if}
		</Field.Field>
	{/if}
{/snippet}

<div class="w-full max-w-sm self-start" data-slot="a2ui-card" data-answerable={isAnswerable}>
	{@render node({ id: ROOT_COMPONENT_ID, scope: '' })}
</div>
