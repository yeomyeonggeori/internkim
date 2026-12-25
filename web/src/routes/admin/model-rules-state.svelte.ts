import { ModelRuleAction, ModelRuleMatcher, type ModelRule } from '$lib/model-rules/model-rule';
import { modelRulePatternFault } from '$lib/model-rules/model-rule-pattern';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { modelRulesRead } from '../settings/settings-reads';
import { addModelRule, deleteModelRule, updateModelRule, type ModelRuleChange } from './model-rules-api';
import type { modelRulesText } from './model-rules-text';

type ModelRuleDraft = {
	ruleID?: string;
	name: string;
	matcher: ModelRuleMatcher;
	pattern: string;
	description: string;
	action: ModelRuleAction;
};

type ModelRulesText = Pick<
	(typeof modelRulesText)['ko'],
	'contentRequired' | 'loadFailed' | 'nameRequired' | 'patternFaults' | 'removed' | 'removeFailed' | 'saved' | 'saveFailed'
>;

function draftOf(rule: ModelRule | undefined): ModelRuleDraft {
	return {
		ruleID: rule?.ruleID,
		name: rule?.name ?? '',
		matcher: rule?.matcher ?? ModelRuleMatcher.Regex,
		pattern: rule?.pattern ?? '',
		description: rule?.description ?? '',
		action: rule?.action ?? ModelRuleAction.Mask
	};
}

function changeOf(draft: ModelRuleDraft): ModelRuleChange {
	const content = draft.matcher === ModelRuleMatcher.Regex ? { pattern: draft.pattern } : { description: draft.description.trim() };
	return { name: draft.name.trim(), ...content, action: draft.action };
}

function store(draft: ModelRuleDraft): Promise<ModelRule> {
	if (draft.ruleID) return updateModelRule(draft.ruleID, changeOf(draft));
	return addModelRule({ ...changeOf(draft), matcher: draft.matcher });
}

function byName(left: ModelRule, right: ModelRule): number {
	return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

export class ModelRulesState {
	loadError = $state('');
	draft = $state<ModelRuleDraft>();
	isEditing = $state(false);
	isConfirmingRemoval = $state(false);
	isSaving = $state(false);
	saveError = $state('');

	private edited = $state.raw<ModelRule>();
	private hasTriedToSave = $state(false);
	private readonly text: ModelRulesText;

	readonly rules = $derived(modelRulesRead.value);
	readonly hasTyped = $derived(JSON.stringify(this.draft) !== JSON.stringify(draftOf(this.edited)));
	readonly nameError = $derived(this.hasTriedToSave ? this.nameFault() : '');
	readonly contentError = $derived(this.hasTriedToSave ? this.contentFault() : '');

	constructor(text: ModelRulesText) {
		this.text = text;
	}

	async load(): Promise<void> {
		try {
			await modelRulesRead.read();
		} catch (error) {
			this.loadError = this.failureOf(error, this.text.loadFailed);
		}
	}

	startEditing(rule?: ModelRule): void {
		this.edited = rule;
		this.draft = draftOf(rule);
		this.hasTriedToSave = false;
		this.saveError = '';
		this.isEditing = true;
	}

	stopEditing(): void {
		if (!this.isSaving) this.isEditing = false;
	}

	chooseMatcher(chosen: string): void {
		if (!this.draft) return;
		if (chosen === ModelRuleMatcher.Regex) this.draft = { ...this.draft, matcher: chosen, action: ModelRuleAction.Mask };
		if (chosen === ModelRuleMatcher.Jev) this.draft = { ...this.draft, matcher: chosen, action: ModelRuleAction.Block };
	}

	chooseAction(chosen: string): void {
		if (!this.draft) return;
		if (chosen === ModelRuleAction.Block || chosen === ModelRuleAction.Log) this.draft = { ...this.draft, action: chosen };
	}

	async save(): Promise<void> {
		const draft = this.draft;
		this.hasTriedToSave = true;
		if (!draft || this.nameError || this.contentError) return;
		await this.apply(this.text.saved, this.text.saveFailed, async () => {
			const stored = await store(draft);
			return [...this.rulesWithout(stored.ruleID), stored].toSorted(byName);
		});
	}

	async remove(): Promise<void> {
		const ruleID = this.draft?.ruleID;
		this.isConfirmingRemoval = false;
		if (!ruleID) return;
		await this.apply(this.text.removed, this.text.removeFailed, async () => {
			await deleteModelRule(ruleID);
			return this.rulesWithout(ruleID);
		});
	}

	private nameFault(): string {
		return this.draft?.name.trim() ? '' : this.text.nameRequired;
	}

	private contentFault(): string {
		if (!this.draft) return '';
		if (this.draft.matcher === ModelRuleMatcher.Jev) return this.draft.description.trim() ? '' : this.text.contentRequired;
		const fault = modelRulePatternFault(this.draft.pattern);
		return fault ? this.text.patternFaults[fault] : '';
	}

	private rulesWithout(ruleID: string): ModelRule[] {
		return this.rules?.filter((rule) => rule.ruleID !== ruleID) ?? [];
	}

	private async apply(done: string, failed: string, change: () => Promise<ModelRule[]>): Promise<void> {
		this.isSaving = true;
		this.saveError = '';
		try {
			modelRulesRead.remember(await change());
			this.isEditing = false;
			toast.success(done);
		} catch (error) {
			this.saveError = this.failureOf(error, failed);
		} finally {
			this.isSaving = false;
		}
	}

	private failureOf(error: unknown, failed: string): string {
		return userFacingFailure('admin model rules section request failed', error, { failed });
	}
}
