<script lang="ts">
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Empty from '$lib/components/ui/empty';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as ToggleGroup from '$lib/components/ui/toggle-group';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import {
		ModelRuleAction,
		ModelRuleMatcher,
		modelRuleDescriptionMaximumLength,
		modelRuleNameMaximumLength,
		type ModelRule
	} from '$lib/model-rules/model-rule';
	import {
		modelRulePatternFault,
		modelRulePatternMaximumLength,
		type ModelRulePatternFault
	} from '$lib/model-rules/model-rule-pattern';
	import PendingRow from '../settings/pending-row.svelte';
	import { modelRulesRead } from '../settings/settings-reads';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { addModelRule, deleteModelRule, updateModelRule } from './model-rules-api';

	type Draft = {
		ruleID?: string;
		name: string;
		matcher: ModelRuleMatcher;
		pattern: string;
		description: string;
		action: ModelRuleAction;
	};

	const text = createPageText({
		ko: {
			title: '모델에 보내지 않는 내용',
			description: '정규식에 맞는 부분은 가려서 보내고 답에서 되돌립니다. Jev 판단은 메시지를 받을 때 설명에 해당하는지 보고 막거나 기록만 합니다.',
			add: '규칙 추가',
			createTitle: '새 규칙',
			editTitle: '규칙 고치기',
			name: '이름',
			namePlaceholder: '예: 프로젝트 번호',
			matcher: '방식',
			regex: '정규식',
			jev: 'Jev 판단',
			pattern: '패턴',
			patternPlaceholder: 'PRJ-[0-9]{4}',
			descriptionField: '설명',
			descriptionPlaceholder: '예: 미공개 계약 금액',
			action: '동작',
			mask: '가림',
			block: '막기',
			log: '기록만',
			edit: '고치기',
			save: '저장',
			cancel: '취소',
			remove: '삭제',
			removeTitle: '이 규칙을 삭제할까요?',
			removeDescription: '삭제하면 이 규칙이 가리거나 막던 내용이 다시 모델에 전달됩니다.',
			empty: '규칙이 없습니다.',
			nameRequired: '이름을 입력하세요.',
			descriptionRequired: '설명을 입력하세요.',
			faultEmpty: '패턴을 입력하세요.',
			faultTooLong: '패턴은 512자까지입니다.',
			faultDoesNotCompile: '올바른 정규식이 아닙니다.',
			faultLookaround: '앞뒤 탐색((?=, (?!, (?<=, (?<!)은 쓸 수 없습니다.',
			faultBackreference: '역참조(\\1, \\k<이름>)는 쓸 수 없습니다.',
			saved: '규칙을 저장했습니다.',
			removed: '규칙을 삭제했습니다.',
			loadFailed: '규칙을 불러오지 못했습니다.',
			saveFailed: '규칙을 저장하지 못했습니다.',
			removeFailed: '규칙을 삭제하지 못했습니다.'
		},
		en: {
			title: 'What never reaches a model',
			description: 'A regex rule masks every match before a model call and restores it in the answer. A Jev rule has each incoming message judged against its description, then blocks the message or only logs it.',
			add: 'Add rule',
			createTitle: 'New rule',
			editTitle: 'Edit rule',
			name: 'Name',
			namePlaceholder: 'e.g. Project codes',
			matcher: 'Kind',
			regex: 'Regex',
			jev: 'Jev judgment',
			pattern: 'Pattern',
			patternPlaceholder: 'PRJ-[0-9]{4}',
			descriptionField: 'Description',
			descriptionPlaceholder: 'e.g. Unannounced contract amounts',
			action: 'Action',
			mask: 'Mask',
			block: 'Block',
			log: 'Log only',
			edit: 'Edit',
			save: 'Save',
			cancel: 'Cancel',
			remove: 'Delete',
			removeTitle: 'Delete this rule?',
			removeDescription: 'What this rule masked or blocked will reach the model again.',
			empty: 'No rules yet.',
			nameRequired: 'Enter a name.',
			descriptionRequired: 'Enter a description.',
			faultEmpty: 'Enter a pattern.',
			faultTooLong: 'A pattern is at most 512 characters.',
			faultDoesNotCompile: 'This is not a valid regular expression.',
			faultLookaround: 'Lookahead and lookbehind ((?=, (?!, (?<=, (?<!) are not supported.',
			faultBackreference: 'Backreferences (\\1, \\k<name>) are not supported.',
			saved: 'Saved the rule.',
			removed: 'Deleted the rule.',
			loadFailed: 'Could not load the rules.',
			saveFailed: 'Could not save the rule.',
			removeFailed: 'Could not delete the rule.'
		}
	});

	const rules = $derived(modelRulesRead.value ?? []);
	const hasLoaded = $derived(modelRulesRead.value !== undefined);
	let loadError = $state('');
	let draft = $state<Draft | null>(null);
	let validationAttempted = $state(false);
	let isSaving = $state(false);
	let saveError = $state('');
	let removalConfirmationOpen = $state(false);

	const nameError = $derived(draft && !draft.name.trim() ? text.nameRequired : '');
	const contentError = $derived(draft ? contentErrorOf(draft) : '');

	onMount(async () => {
		try {
			await modelRulesRead.read();
		} catch (error) {
			loadError = userFacingFailure('admin model rules section request failed', error, { failed: text.loadFailed });
		}
	});

	function patternFaultText(fault: ModelRulePatternFault): string {
		const faults: Record<ModelRulePatternFault, string> = {
			empty: text.faultEmpty,
			too_long: text.faultTooLong,
			does_not_compile: text.faultDoesNotCompile,
			lookaround: text.faultLookaround,
			backreference: text.faultBackreference
		};
		return faults[fault];
	}

	function contentErrorOf(rule: Draft): string {
		if (rule.matcher === ModelRuleMatcher.Jev) return rule.description.trim() ? '' : text.descriptionRequired;
		const fault = modelRulePatternFault(rule.pattern);
		return fault ? patternFaultText(fault) : '';
	}

	function actionLabel(action: ModelRuleAction): string {
		const labels: Record<ModelRuleAction, string> = { mask: text.mask, block: text.block, log: text.log };
		return labels[action];
	}

	function startCreate(): void {
		draft = { name: '', matcher: ModelRuleMatcher.Regex, pattern: '', description: '', action: ModelRuleAction.Mask };
		validationAttempted = false;
		saveError = '';
	}

	function startEdit(rule: ModelRule): void {
		draft = {
			ruleID: rule.ruleID,
			name: rule.name,
			matcher: rule.matcher,
			pattern: rule.pattern ?? '',
			description: rule.description ?? '',
			action: rule.action
		};
		validationAttempted = false;
		saveError = '';
	}

	function chooseMatcher(chosen: string): void {
		if (!draft) return;
		if (chosen === ModelRuleMatcher.Regex) draft = { ...draft, matcher: ModelRuleMatcher.Regex, action: ModelRuleAction.Mask };
		if (chosen === ModelRuleMatcher.Jev) draft = { ...draft, matcher: ModelRuleMatcher.Jev, action: ModelRuleAction.Block };
	}

	function chooseAction(chosen: string): void {
		if (!draft) return;
		if (chosen === ModelRuleAction.Block || chosen === ModelRuleAction.Log) draft = { ...draft, action: chosen };
	}

	function contentOf(rule: Draft): { pattern?: string; description?: string } {
		return rule.matcher === ModelRuleMatcher.Regex ? { pattern: rule.pattern } : { description: rule.description.trim() };
	}

	function savedRule(rule: Draft): Promise<ModelRule> {
		const change = { name: rule.name.trim(), ...contentOf(rule), action: rule.action };
		if (rule.ruleID) return updateModelRule(rule.ruleID, change);
		return addModelRule({ ...change, matcher: rule.matcher });
	}

	function byName(left: ModelRule, right: ModelRule): number {
		return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
	}

	async function save(): Promise<void> {
		if (!draft) return;
		validationAttempted = true;
		if (nameError || contentError) return;
		isSaving = true;
		saveError = '';
		try {
			const saved = await savedRule(draft);
			modelRulesRead.remember([...rules.filter((rule) => rule.ruleID !== saved.ruleID), saved].toSorted(byName));
			draft = null;
			toast.success(text.saved);
		} catch (error) {
			saveError = userFacingFailure('admin model rules section request failed', error, { failed: text.saveFailed });
		} finally {
			isSaving = false;
		}
	}

	async function remove(): Promise<void> {
		const ruleID = draft?.ruleID;
		if (!ruleID) return;
		isSaving = true;
		saveError = '';
		try {
			await deleteModelRule(ruleID);
			modelRulesRead.remember(rules.filter((rule) => rule.ruleID !== ruleID));
			draft = null;
			toast.success(text.removed);
		} catch (error) {
			saveError = userFacingFailure('admin model rules section request failed', error, { failed: text.removeFailed });
		} finally {
			isSaving = false;
		}
	}
</script>

{#if loadError}<PageNotice icon={TriangleAlertIcon} title={loadError} />{/if}

<Card.Root data-testid="model-rules-section">
	<Card.Header>
		<Card.Title>{text.title}</Card.Title>
		<Card.Description>{text.description}</Card.Description>
		{#if !draft && (hasLoaded || !loadError)}
			<Card.Action><Button variant="outline" size="sm" disabled={!hasLoaded} onclick={startCreate}>{text.add}</Button></Card.Action>
		{/if}
	</Card.Header>
	<Card.Content class="grid gap-3">
		{#if draft}
			<div class="grid gap-4 rounded-lg border p-4" data-testid="model-rule-editor">
				<h3 class="text-sm font-semibold">{draft.ruleID ? text.editTitle : text.createTitle}</h3>
				<div class="grid gap-4 md:grid-cols-2">
					<Field.Field data-invalid={validationAttempted && !!nameError}>
						<Field.Label for="model-rule-name">{text.name}</Field.Label>
						<Input id="model-rule-name" bind:value={draft.name} maxlength={modelRuleNameMaximumLength} placeholder={text.namePlaceholder} disabled={isSaving} aria-invalid={validationAttempted && !!nameError} />
						{#if validationAttempted && nameError}<Field.Error>{nameError}</Field.Error>{/if}
					</Field.Field>
					<Field.Field>
						<Field.Label>{text.matcher}</Field.Label>
						<ToggleGroup.Root type="single" variant="outline" size="sm" class="w-full" value={draft.matcher} onValueChange={chooseMatcher} disabled={isSaving || !!draft.ruleID} aria-label={text.matcher}>
							<ToggleGroup.Item value={ModelRuleMatcher.Regex} class="flex-1">{text.regex}</ToggleGroup.Item>
							<ToggleGroup.Item value={ModelRuleMatcher.Jev} class="flex-1">{text.jev}</ToggleGroup.Item>
						</ToggleGroup.Root>
					</Field.Field>
				</div>
				{#if draft.matcher === ModelRuleMatcher.Regex}
					<Field.Field data-invalid={validationAttempted && !!contentError}>
						<Field.Label for="model-rule-pattern">{text.pattern}</Field.Label>
						<Input id="model-rule-pattern" class="font-mono" bind:value={draft.pattern} maxlength={modelRulePatternMaximumLength} placeholder={text.patternPlaceholder} disabled={isSaving} autocomplete="off" spellcheck={false} aria-invalid={validationAttempted && !!contentError} />
						{#if validationAttempted && contentError}<Field.Error>{contentError}</Field.Error>{/if}
					</Field.Field>
				{:else}
					<Field.Field data-invalid={validationAttempted && !!contentError}>
						<Field.Label for="model-rule-description">{text.descriptionField}</Field.Label>
						<Textarea id="model-rule-description" class="min-h-16" bind:value={draft.description} maxlength={modelRuleDescriptionMaximumLength} placeholder={text.descriptionPlaceholder} disabled={isSaving} aria-invalid={validationAttempted && !!contentError} />
						{#if validationAttempted && contentError}<Field.Error>{contentError}</Field.Error>{/if}
					</Field.Field>
				{/if}
				<Field.Field>
					<Field.Label>{text.action}</Field.Label>
					{#if draft.matcher === ModelRuleMatcher.Regex}
						<p class="text-sm">{text.mask}</p>
					{:else}
						<ToggleGroup.Root type="single" variant="outline" size="sm" class="w-full md:w-1/2" value={draft.action} onValueChange={chooseAction} disabled={isSaving} aria-label={text.action}>
							<ToggleGroup.Item value={ModelRuleAction.Block} class="flex-1">{text.block}</ToggleGroup.Item>
							<ToggleGroup.Item value={ModelRuleAction.Log} class="flex-1">{text.log}</ToggleGroup.Item>
						</ToggleGroup.Root>
					{/if}
				</Field.Field>
				{#if saveError}<Field.Error>{saveError}</Field.Error>{/if}
				<div class="flex items-center justify-between gap-2">
					<div>
						{#if draft.ruleID}
							<Button variant="destructive" size="sm" onclick={() => (removalConfirmationOpen = true)} disabled={isSaving}>{text.remove}</Button>
						{/if}
					</div>
					<div class="flex gap-2">
						<Button variant="outline" size="sm" onclick={() => (draft = null)} disabled={isSaving}>{text.cancel}</Button>
						<Button size="sm" onclick={() => void save()} disabled={isSaving}>{text.save}</Button>
					</div>
				</div>
			</div>
		{/if}

		{#if !hasLoaded && !loadError}
			<PendingRow label={text.title} class="px-3 py-2" />
		{:else if hasLoaded && rules.length === 0 && !draft}
			<Empty.Root class="min-h-14 border p-3"><Empty.Header><Empty.Title>{text.empty}</Empty.Title></Empty.Header></Empty.Root>
		{:else if rules.length > 0}
			<ul class="divide-y rounded-lg border">
				{#each rules as rule (rule.ruleID)}
					<li class="flex items-center gap-3 px-3 py-2">
						<div class="grid min-w-0 flex-1 gap-0.5">
							<div class="flex items-center gap-2">
								<span class="truncate text-sm font-medium">{rule.name}</span>
								<Badge variant="secondary">{rule.matcher === ModelRuleMatcher.Regex ? text.regex : text.jev}</Badge>
								<Badge variant={rule.action === ModelRuleAction.Block ? 'destructive' : 'outline'}>{actionLabel(rule.action)}</Badge>
							</div>
							{#if rule.pattern}
								<code class="truncate font-mono text-xs text-muted-foreground">{rule.pattern}</code>
							{:else}
								<span class="truncate text-xs text-muted-foreground">{rule.description}</span>
							{/if}
						</div>
						<Button variant="ghost" size="sm" onclick={() => startEdit(rule)} disabled={isSaving}>{text.edit}</Button>
					</li>
				{/each}
			</ul>
		{/if}
	</Card.Content>
</Card.Root>

<AlertDialog.Root open={removalConfirmationOpen} onOpenChange={(open) => (removalConfirmationOpen = open)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.removeTitle}</AlertDialog.Title>
			<AlertDialog.Description>{text.removeDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={() => {
					removalConfirmationOpen = false;
					void remove();
				}}
			>
				{text.remove}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
