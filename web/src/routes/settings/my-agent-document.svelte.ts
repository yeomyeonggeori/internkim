import { defaultCallMe } from '$lib/persona/languages';
import { draftToUser, userToDraft, type UserDraft } from '$lib/persona/user-draft';
import {
	morningBriefingDefaults,
	weeklyReportDefaults,
	type MorningBriefingSettings,
	type WeeklyReportSettings
} from '$lib/persona/user-schema-defaults';
import { isSupabaseConfigured, type SignedInMember } from '$lib/supabase-session';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import type { AgentUser } from '../admin/admin-types';
import { updateMyAgentDocument } from './persona-api';
import { myAgentDocumentRead, signedInMemberRead } from './settings-reads';
import type { companySettingsText } from './text';

type MyAgentText = Pick<(typeof companySettingsText)['ko']['persona'], 'userLoadError' | 'userSaveError' | 'saved'>;

export type RegularReports = { morningBriefing: MorningBriefingSettings; weeklyReport: WeeklyReportSettings };

const emptyDocument: AgentUser = { schemaVersion: 1 };

function draftOf(document: AgentUser, member: SignedInMember | undefined): UserDraft {
	const answered = userToDraft(document);
	if (!member) return answered;
	const languageDefault = answered.languageDefault || member.companyLocale;
	return { ...answered, languageDefault, callMe: answered.callMe || defaultCallMe(member.name, languageDefault) };
}

function reportsOf(document: AgentUser): RegularReports {
	return {
		morningBriefing: { ...morningBriefingDefaults(), ...document.morningBriefing },
		weeklyReport: { ...weeklyReportDefaults(), ...document.weeklyReport }
	};
}

export class MyAgentDocument {
	draft = $state<UserDraft>(draftOf(myAgentDocumentRead.value ?? emptyDocument, signedInMemberRead.value));
	reports = $state<RegularReports>(reportsOf(myAgentDocumentRead.value ?? emptyDocument));
	hasLoaded = $state(myAgentDocumentRead.value !== undefined);
	isFresh = $state(false);
	isLoading = $state(false);
	isSaving = $state(false);
	loadError = $state('');
	saveError = $state('');

	private readonly text: MyAgentText;
	private lastSave: Promise<unknown> = Promise.resolve();
	private unsavedReports: Partial<RegularReports> = {};
	private isSavingReports = false;

	constructor(text: MyAgentText) {
		this.text = text;
	}

	async load(): Promise<void> {
		if (this.isLoading) return;
		this.isLoading = true;
		this.loadError = '';
		try {
			const [loaded, member] = await Promise.all([
				myAgentDocumentRead.read(),
				isSupabaseConfigured() ? signedInMemberRead.read() : undefined
			]);
			this.draft = draftOf(loaded, member);
			this.reports = reportsOf(loaded);
			this.hasLoaded = true;
			this.isFresh = true;
		} catch {
			this.loadError = this.text.userLoadError;
		} finally {
			this.isLoading = false;
		}
	}

	async saveDraft(): Promise<void> {
		if (!this.isFresh || this.isSaving) return;
		this.isSaving = true;
		this.saveError = '';
		try {
			const saved = await this.save(({ morningBriefing, weeklyReport }) =>
				draftToUser({ ...this.draft, morningBriefing, weeklyReport })
			);
			this.draft = userToDraft(saved);
			toast.success(this.text.saved);
		} catch (error) {
			this.saveError = userFacingFailure('settings my agent request failed', error, { failed: this.text.userSaveError });
		} finally {
			this.isSaving = false;
		}
	}

	async changeReports(change: Partial<RegularReports>): Promise<void> {
		this.reports = { ...this.reports, ...change };
		this.unsavedReports = { ...this.unsavedReports, ...change };
		if (this.isSavingReports) return;
		this.isSavingReports = true;
		try {
			while (Object.keys(this.unsavedReports).length > 0) await this.saveReports();
		} catch (error) {
			this.unsavedReports = {};
			toast.error(userFacingFailure('settings regular reports request failed', error, { failed: this.text.userSaveError }));
		} finally {
			this.isSavingReports = false;
			this.reports = reportsOf(myAgentDocumentRead.value ?? emptyDocument);
		}
	}

	private saveReports(): Promise<AgentUser> {
		const change = this.unsavedReports;
		this.unsavedReports = {};
		return this.save((stored) => ({ ...stored, ...change }));
	}

	private save(documentAfter: (stored: AgentUser) => AgentUser): Promise<AgentUser> {
		const saving = this.lastSave.then(async () => {
			const saved = await updateMyAgentDocument(documentAfter(myAgentDocumentRead.value ?? emptyDocument));
			myAgentDocumentRead.remember(saved);
			return saved;
		});
		this.lastSave = saving.catch(() => undefined);
		return saving;
	}
}
