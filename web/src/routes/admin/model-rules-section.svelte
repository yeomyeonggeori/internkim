<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { ModelRuleAction } from '$lib/model-rules/model-rule';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import ModelRuleDialog from './model-rule-dialog.svelte';
	import { ModelRulesState } from './model-rules-state.svelte';
	import { modelRulesText } from './model-rules-text';

	const text = createPageText(modelRulesText);
	const editing = new ModelRulesState(text);

	onMount(() => editing.load());
</script>

{#if editing.loadError}<PageNotice icon={TriangleAlertIcon} title={editing.loadError} />{/if}

<SettingsBlock title={text.title} description={text.description} isList={Boolean(editing.rules?.length)}>
	{#snippet actions()}
		{#if editing.rules || !editing.loadError}
			<Button variant="outline" disabled={!editing.rules} onclick={() => editing.startEditing()}><PlusIcon />{text.add}</Button>
		{/if}
	{/snippet}
	{#if !editing.rules}
		{#if editing.loadError}<SettingsNote>{editing.loadError}</SettingsNote>
		{:else}<SettingsRow title={text.title} isPending />{/if}
	{:else if editing.rules.length === 0}
		<SettingsNote>{text.empty}</SettingsNote>
	{/if}
	{#each editing.rules ?? [] as rule (rule.ruleID)}
		<SettingsRow title={rule.name} description={rule.description ?? undefined} isListItem>
			{#snippet tags()}
				<Badge variant="secondary">{text.matchers[rule.matcher]}</Badge>
				<Badge variant={rule.action === ModelRuleAction.Block ? 'destructive' : 'outline'}>{text.actions[rule.action]}</Badge>
			{/snippet}
			{#snippet details()}
				{#if rule.pattern}
					<p class="text-[13px] leading-4.5 wrap-anywhere text-muted-foreground"><code class="text-xs">{rule.pattern}</code></p>
				{/if}
			{/snippet}
			{#snippet control()}
				<Button variant="outline" aria-label={text.editNamed.replace('{name}', rule.name)} onclick={() => editing.startEditing(rule)}>
					{text.edit}
				</Button>
			{/snippet}
		</SettingsRow>
	{/each}
</SettingsBlock>

<ModelRuleDialog {editing} />
