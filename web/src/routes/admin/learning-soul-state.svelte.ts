import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { learningSoulHistoryRead, learningSoulRead } from '../settings/settings-reads';
import { reviseLearningSoul, SoulRevisionError, type SoulRevision } from './learning-soul-api';
import type { learningSoulText } from './learning-soul-text';
import { soulChangesBetween, soulDocumentOf, soulOf, type SoulChange } from './soul-document';
import { soulDraftOf, soulOfDraft, type SoulDraft } from './soul-draft';

type SoulText = Pick<
	(typeof learningSoulText)['ko'],
	'failed' | 'forbidden' | 'reverted' | 'revertReason' | 'saved' | 'saveFailed' | 'stale'
>;

export class LearningSoulState {
	soul = $state<SoulRevision | undefined>(learningSoulRead.value);
	history = $state<SoulRevision[] | undefined>(learningSoulHistoryRead.value);
	loadError = $state('');
	saveError = $state('');
	draft = $state<SoulDraft>();
	isEditing = $state(false);
	revertTarget = $state<SoulRevision>();
	isConfirmingRevert = $state(false);
	isSaving = $state(false);

	private readonly text: SoulText;

	readonly current = $derived(this.soul ? soulOf(this.soul.document) : undefined);
	readonly earlier = $derived(this.versionsBefore(this.soul?.version ?? 0));
	readonly canRevert = $derived(this.soul !== undefined && this.soul.origin !== 'initial' && this.earlier.length > 0);
	readonly hasTyped = $derived(
		this.current !== undefined && JSON.stringify(this.draft) !== JSON.stringify(soulDraftOf(this.current))
	);

	constructor(text: SoulText) {
		this.text = text;
	}

	async load(): Promise<void> {
		try {
			await Promise.all([this.loadSoul(), this.loadHistory()]);
		} catch (error) {
			this.loadError = userFacingFailure('the learning soul could not be loaded', error, { failed: this.text.failed });
		}
	}

	changesOf(revision: SoulRevision): SoulChange[] {
		const previous = this.versionsBefore(revision.version)[0];
		return previous ? soulChangesBetween(soulOf(previous.document), soulOf(revision.document)) : [];
	}

	startEditing(): void {
		if (!this.current) return;
		this.draft = soulDraftOf(this.current);
		this.saveError = '';
		this.isEditing = true;
	}

	stopEditing(): void {
		if (!this.isSaving) this.isEditing = false;
	}

	async saveDraft(): Promise<void> {
		if (!this.draft) return;
		this.saveError = '';
		this.saveError = await this.revise(soulDocumentOf(soulOfDraft(this.draft)), this.draft.reason.trim(), this.text.saved);
		if (!this.saveError) this.isEditing = false;
	}

	askToRevert(): void {
		this.revertTarget = this.earlier[0];
		this.isConfirmingRevert = this.revertTarget !== undefined;
	}

	async revertLatest(): Promise<void> {
		if (!this.revertTarget) return;
		const version = String(this.revertTarget.version);
		const failure = await this.revise(
			this.revertTarget.document,
			this.text.revertReason.replace('{version}', version),
			this.text.reverted.replace('{version}', version)
		);
		this.isConfirmingRevert = false;
		if (failure) toast.error(failure);
	}

	private get isSafeToReplace(): boolean {
		return !this.isEditing && !this.isSaving && !this.isConfirmingRevert;
	}

	private versionsBefore(version: number): SoulRevision[] {
		const earlier = this.history?.filter((revision) => revision.version < version) ?? [];
		return earlier.sort((first, second) => second.version - first.version);
	}

	private async loadSoul(): Promise<void> {
		const shown = this.soul;
		const loaded = await learningSoulRead.read();
		if (this.soul === shown && this.isSafeToReplace) this.soul = loaded;
	}

	private async loadHistory(): Promise<void> {
		const shown = this.history;
		const loaded = await learningSoulHistoryRead.read();
		if (!this.history || (this.history === shown && this.isSafeToReplace)) this.history = loaded;
	}

	private async reload(): Promise<void> {
		try {
			const [soul, history] = await Promise.all([learningSoulRead.refresh(), learningSoulHistoryRead.refresh()]);
			this.soul = soul;
			this.history = history;
			this.loadError = '';
		} catch (error) {
			this.loadError = userFacingFailure('the learning soul could not be reloaded', error, { failed: this.text.failed });
		}
	}

	private async revise(document: unknown, reason: string, successMessage: string): Promise<string> {
		if (!this.soul) return this.text.saveFailed;
		this.isSaving = true;
		try {
			await reviseLearningSoul(this.soul.version, document, reason);
			await this.reload();
			toast.success(successMessage);
			return '';
		} catch (error) {
			if (error instanceof SoulRevisionError && error.status === 409) await this.reload();
			return this.failureOf(error);
		} finally {
			this.isSaving = false;
		}
	}

	private failureOf(error: unknown): string {
		console.warn('the learning soul was not changed', error);
		if (error instanceof SoulRevisionError && error.status === 409) return this.text.stale;
		if (error instanceof SoulRevisionError && error.status === 403) return this.text.forbidden;
		return this.text.saveFailed;
	}
}
