import { toast } from 'svelte-sonner';
import { learnedSkillsRead, learningSettingsRead } from '../settings/settings-reads';
import {
	fetchLearnedSkillHistory,
	updateLearnedSkill,
	updateLearningSettings,
	type LearnedSkill,
	type LearnedSkillInventory
} from './learned-skills-api';
import type { learnedSkillsText } from './learned-skills-text';
import { isSkillReadAccessDenied } from './skill-read-error';

type LearningSettings = { enabled: boolean; activeLimit: number };
type Work = 'load' | 'history' | 'change' | 'settings';
type LearnedSkillsText = Pick<
	(typeof learnedSkillsText)['ko'],
	'actionFailed' | 'disabledSaved' | 'enabledSaved' | 'limitSaved' | 'saveFailed'
>;

export const procedureLimitRange = { least: 1, most: 100 };

function allowedLimit(typed: number | null | undefined, current: number): number {
	const wanted = Math.round(Number(typed)) || current;
	return Math.min(procedureLimitRange.most, Math.max(procedureLimitRange.least, wanted));
}

export class LearnedSkillsState {
	inventory = $state<LearnedSkillInventory | undefined>(learnedSkillsRead.value);
	settings = $state<LearningSettings | undefined>(learningSettingsRead.value);
	areSettingsFresh = $state(false);
	limitDraft = $state<number | null>();
	isSavingSettings = $state(false);
	isLoading = $state(true);
	hasReadFailed = $state(false);
	pendingID = $state('');
	history = $state<LearnedSkill[]>();
	hasHistoryFailed = $state(false);
	isShowingDetails = $state(false);
	retireTarget = $state<LearnedSkill>();
	isConfirmingRetire = $state(false);

	private selectedID = $state('');
	private readonly text: LearnedSkillsText;
	private readonly turns: Record<Work, number> = { load: 0, history: 0, change: 0, settings: 0 };
	private authorityGeneration = 0;

	readonly inUse = $derived(this.inventory?.skills.filter((skill) => skill.state === 'offered') ?? []);
	readonly notInUse = $derived(this.inventory?.skills.filter((skill) => skill.state !== 'offered') ?? []);
	readonly selected = $derived(this.inventory?.skills.find((skill) => skill.id === this.selectedID));

	constructor(text: LearnedSkillsText) {
		this.text = text;
	}

	async load(): Promise<void> {
		const isCurrent = this.begin('load');
		this.isLoading = true;
		this.hasReadFailed = false;
		try {
			await Promise.all([this.loadInventory(isCurrent), this.loadSettings(isCurrent)]);
		} catch (error) {
			if (isCurrent()) this.reportReadFailure(error);
		} finally {
			if (isCurrent()) this.isLoading = false;
		}
	}

	async setEnabled(enabled: boolean): Promise<void> {
		if (!this.settings) return;
		await this.saveSettings({ ...this.settings, enabled }, enabled ? this.text.enabledSaved : this.text.disabledSaved);
	}

	async saveLimit(): Promise<void> {
		if (!this.settings) return;
		const typed = this.limitDraft;
		const activeLimit = allowedLimit(typed, this.settings.activeLimit);
		const isSaved = await this.saveSettings(
			{ ...this.settings, activeLimit },
			this.text.limitSaved.replace('{count}', String(activeLimit))
		);
		if (isSaved && this.limitDraft === typed) this.limitDraft = undefined;
	}

	async showDetails(skill: LearnedSkill): Promise<void> {
		const isCurrent = this.begin('history');
		this.selectedID = skill.id;
		this.isShowingDetails = true;
		this.history = undefined;
		this.hasHistoryFailed = false;
		try {
			const history = await fetchLearnedSkillHistory(skill.id);
			if (isCurrent()) this.history = history;
		} catch (error) {
			if (isCurrent()) this.reportHistoryFailure(error);
		}
	}

	async change(skillID: string, action: 'protect' | 'retire' | 'restore', isProtected = false): Promise<void> {
		if (this.pendingID) return;
		const isCurrent = this.begin('change');
		this.pendingID = skillID;
		try {
			await updateLearnedSkill(skillID, action, isProtected);
			if (isCurrent()) await this.load();
		} catch (error) {
			console.warn('the learned procedure was not changed', error);
			if (isCurrent()) toast.error(this.text.actionFailed);
		} finally {
			if (isCurrent()) this.pendingID = '';
		}
	}

	askToRetire(skill: LearnedSkill): void {
		this.retireTarget = skill;
		this.isConfirmingRetire = true;
	}

	async retire(): Promise<void> {
		if (!this.retireTarget) return;
		this.isConfirmingRetire = false;
		await this.change(this.retireTarget.id, 'retire');
	}

	private begin(work: Work): () => boolean {
		const turn = ++this.turns[work];
		const generation = this.authorityGeneration;
		return () => turn === this.turns[work] && generation === this.authorityGeneration;
	}

	private async loadInventory(isCurrent: () => boolean): Promise<void> {
		const inventory = await learnedSkillsRead.refresh().catch((error: unknown) => this.refuse(error, isCurrent));
		if (isCurrent()) this.inventory = inventory;
	}

	private async loadSettings(isCurrent: () => boolean): Promise<void> {
		const shown = this.settings;
		const settings = await learningSettingsRead.refresh().catch((error: unknown) => this.refuse(error, isCurrent));
		if (!isCurrent()) return;
		this.areSettingsFresh = true;
		if (this.settings === shown) this.settings = settings;
	}

	private refuse(error: unknown, isCurrent: () => boolean): never {
		if (isCurrent() && isSkillReadAccessDenied(error)) this.reportReadFailure(error);
		throw error;
	}

	private reportReadFailure(error: unknown): void {
		console.warn('the learned procedures could not be read', error);
		if (isSkillReadAccessDenied(error)) this.forgetEverything();
		this.hasReadFailed = true;
	}

	private reportHistoryFailure(error: unknown): void {
		if (isSkillReadAccessDenied(error)) {
			this.reportReadFailure(error);
			return;
		}
		console.warn('the history of the learned procedure could not be read', error);
		this.hasHistoryFailed = true;
	}

	private forgetEverything(): void {
		this.authorityGeneration += 1;
		learnedSkillsRead.forget();
		learningSettingsRead.forget();
		this.inventory = undefined;
		this.settings = undefined;
		this.areSettingsFresh = false;
		this.isLoading = false;
		this.pendingID = '';
		this.history = undefined;
		this.isShowingDetails = false;
		this.retireTarget = undefined;
		this.isConfirmingRetire = false;
	}

	private async saveSettings(wanted: LearningSettings, savedMessage: string): Promise<boolean> {
		if (!this.settings || this.isSavingSettings) return false;
		const isCurrent = this.begin('settings');
		const previous = this.settings;
		this.settings = wanted;
		this.isSavingSettings = true;
		try {
			await updateLearningSettings(wanted);
			if (isCurrent()) learningSettingsRead.remember(wanted);
			toast.success(savedMessage);
			return true;
		} catch (error) {
			console.warn('the learning settings were not saved', error);
			if (isCurrent()) this.settings = previous;
			toast.error(this.text.saveFailed);
			return false;
		} finally {
			this.isSavingSettings = false;
		}
	}
}
