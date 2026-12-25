<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as InputGroup from '$lib/components/ui/input-group';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Switch } from '$lib/components/ui/switch';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import PendingControl from '../settings/pending-control.svelte';
	import SettingsBlock from '../settings/settings-block.svelte';
	import SettingsNote from '../settings/settings-note.svelte';
	import SettingsRow from '../settings/settings-row.svelte';
	import LearnedProcedureDialog from './learned-procedure-dialog.svelte';
	import LearnedProcedures from './learned-procedures.svelte';
	import { LearnedSkillsState, procedureLimitRange } from './learned-skills-state.svelte';
	import { learnedSkillsText } from './learned-skills-text';

	const text = createPageText(learnedSkillsText);
	const fieldID = $props.id();
	const learned = new LearnedSkillsState(text);

	const isLocked = $derived(!learned.areSettingsFresh || learned.isSavingSettings);
	const shownLimit = $derived(learned.limitDraft === undefined ? learned.settings?.activeLimit : learned.limitDraft);

	function saveLimit(event: SubmitEvent): void {
		event.preventDefault();
		void learned.saveLimit();
	}

	onMount(() => learned.load());
</script>

{#if learned.hasReadFailed}<PageNotice icon={TriangleAlertIcon} title={text.failed} />{/if}

<SettingsBlock title={text.title}>
	{#if !learned.settings && learned.hasReadFailed}
		<SettingsNote>{text.settingsFailed}</SettingsNote>
	{:else}
		<SettingsRow title={text.learnFromCorrections} labelFor="enabled-{fieldID}" description={text.learnFromCorrectionsDescription}>
			{#snippet control()}
				{#if learned.settings}
					<Switch
						id="enabled-{fieldID}"
						aria-label={text.title}
						bind:checked={() => learned.settings?.enabled ?? false, (wanted) => void learned.setEnabled(wanted)}
						disabled={isLocked}
					/>
				{:else}
					<p role="status" aria-busy="true" aria-label={text.title} class="sr-only"></p>
					<Skeleton aria-hidden="true" class="h-[18.4px] w-8 rounded-full" />
				{/if}
			{/snippet}
		</SettingsRow>
		<SettingsRow title={text.limit} labelFor="limit-{fieldID}" isField>
			{#snippet control()}
				<form class="flex w-full items-center gap-2" onsubmit={saveLimit}>
					<PendingControl isPending={!learned.settings} line="w-6" class="min-w-0 flex-1">
						<InputGroup.Root>
							<InputGroup.Input
								id="limit-{fieldID}"
								type="number"
								min={procedureLimitRange.least}
								max={procedureLimitRange.most}
								bind:value={() => shownLimit, (typed) => (learned.limitDraft = typed)}
								disabled={!learned.settings}
							/>
							<InputGroup.Addon align="inline-end"><InputGroup.Text>{text.limitUnit}</InputGroup.Text></InputGroup.Addon>
						</InputGroup.Root>
					</PendingControl>
					<Button type="submit" variant="outline" aria-label={text.saveLimit} disabled={isLocked}>{text.save}</Button>
				</form>
			{/snippet}
		</SettingsRow>
	{/if}
</SettingsBlock>

<LearnedProcedures {learned} />
<LearnedProcedureDialog {learned} />
