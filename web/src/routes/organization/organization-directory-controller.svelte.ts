import type { AdminPageText } from '../admin/admin-types';
import type { Locale } from '../../lib/i18n/locale.svelte';
import { signedInEmail } from '$lib/signed-in-email';
import { isSupabaseConfigured, supabaseMemberRole } from '$lib/supabase-session';
import { ToolRefused } from '$lib/tool-answer';
import { toast } from 'svelte-sonner';
import { fetchAdminSession } from '../admin/admin-api';
import { adminSessionRole, canManageOrganization } from '../admin/admin-role-policy';
import {
	fetchOrganizationDirectory,
	organizationApiErrorMessage,
	deleteOrganizationGroup,
	saveOrganizationGroups,
	saveOrganizationProfiles,
	saveOwnOrganizationProfile,
	type OwnOrganizationProfile
} from './organization-api';
import { forgetLastSeenDirectory, lastSeenDirectory, rememberDirectory } from './organization-last-seen';
import { filterOrganizationRecords, organizationFilterOptions, unassignedGroupID } from './organization-directory-model';
import { organizationGroupSavePlan } from './organization-group-controller';
import { OrganizationOrganizationEditController } from './organization-edit-controller.svelte';
import { organizationOrganizationTree, type OrganizationOrganizationTree } from './organization-tree-model';
import {
	beginOrganizationProfileEdit,
	clearOrganizationProfileSaving,
	hasInvalidOrganizationSupervisor,
	hasUnsavedOrganizationProfileEdits,
	isOrganizationProfileChanged,
	isOrganizationProfileSaving,
	markOrganizationProfileSaving,
	normalizedOrganizationRecords,
	organizationProfileSnapshots,
	reconcileOrganizationProfileEdits,
	removeOrganizationProfileEdit,
	type OrgProfileSnapshot
} from './organization-profile-edit-controller';
import { normalizeOrgProfileRecord, orgProfileUpdate } from '../admin/organization-profile-model';
import { replaceOrganizationRecord } from './organization-background-save';
import { organizationOrganizationSections, type OrganizationOrganizationSection } from './organization-model';
import type { OrgGroup, UserRecord, UsersResponse } from '../../lib/organization/types';
import type { organizationDirectoryText } from './text';
import type { PageText } from '$lib/i18n/page-text.svelte';

type OrganizationDirectoryPageText = PageText<typeof organizationDirectoryText>;

export class OrganizationDirectoryController {
	records = $state<UserRecord[]>([]);
	groups = $state<OrgGroup[]>([]);
	representativeID = $state('');
	query = $state('');
	groupID = $state('');
	selectedUserID = $state('');
	editingUserID = $state('');
	isFilterOpen = $state(false);
	isAddingGroup = $state(false);
	isLoading = $state(true);
	hasTeams = $state(false);
	private areTeamsCurrent = $state(false);
	isSavingGroups = $state(false);
	canManage = $state(false);
	sessionEmail = $state('');
	isSavingOwnProfile = $state(false);
	isConfirmingDiscard = $state(false);
	errorMessage = $state('');
	loadErrorMessage = $state('');
	newGroupName = $state('');
	newGroupParentID = $state('');
	originalProfiles = $state<Record<string, OrgProfileSnapshot>>({});
	editingRecordsByUserID = $state<Record<string, UserRecord>>({});
	savingProfileUserIDs = $state<Record<string, boolean>>({});
	organizationEdit = new OrganizationOrganizationEditController();

	options = $derived(organizationFilterOptions(this.records, this.groups));
	selectedRecord = $derived(this.records.find((record) => record.memberID === this.selectedUserID));
	selectedEditingRecord = $derived(this.selectedRecord ? this.editingRecordsByUserID[this.selectedRecord.memberID] : undefined);
	selectedRecordIsEditing = $derived(Boolean(this.selectedRecord && this.editingUserID === this.selectedRecord.memberID && this.selectedEditingRecord));
	isSavingSelectedProfile = $derived(this.selectedRecord ? this.isSavingProfile(this.selectedRecord.memberID) : false);
	hasInvalidSelectedSupervisor = $derived(this.selectedEditingRecord ? this.hasInvalidSupervisor(this.selectedEditingRecord) : false);

	private adminBaseURL: string;
	private text: OrganizationDirectoryPageText;
	private adminPageText: AdminPageText;
	private resolveLocale: () => Locale;
	private loadGeneration = 0;
	private isDisposed = false;
	private isDirectoryDenied = false;

	constructor(adminBaseURL: string, text: OrganizationDirectoryPageText, adminPageText: AdminPageText, resolveLocale: () => Locale = () => 'ko', private readonly workspaceScope = '') {
		this.adminBaseURL = adminBaseURL;
		this.text = text;
		this.adminPageText = adminPageText;
		this.resolveLocale = resolveLocale;
		const cached = lastSeenDirectory(workspaceScope);
		this.records = cached?.records ?? [];
		this.groups = cached?.groups ?? [];
		this.representativeID = cached?.representativeID ?? '';
		this.isLoading = !cached;
		this.hasTeams = Boolean(cached);
	}

	dispose(): void {
		this.isDisposed = true;
		this.loadGeneration += 1;
	}

	get organizationSections(): OrganizationOrganizationSection[] {
		const records = filterOrganizationRecords(this.records, { query: this.query, groupID: this.groupID === unassignedGroupID ? unassignedGroupID : '' });
		if (this.groupID === unassignedGroupID) return organizationOrganizationSections(records, [], this.text.unassignedTeam, '', records, this.resolveLocale(), this.representativeID);
		return organizationOrganizationSections(records, this.activeGroups, this.text.allOrganizations, this.groupID, this.records, this.resolveLocale(), this.representativeID);
	}

	get canManageTeams(): boolean {
		return this.canManage && this.areTeamsCurrent;
	}

	get activeGroups(): OrgGroup[] {
		return this.organizationEdit.isEditing ? this.organizationEdit.draftGroups : this.groups;
	}

	get organizationTree(): OrganizationOrganizationTree {
		return organizationOrganizationTree(this.activeGroups, this.records, this.text.allOrganizations);
	}

	get selectedOrganizationName(): string {
		if (!this.groupID) return this.text.allOrganizations;
		if (this.groupID === unassignedGroupID) return this.text.unassignedTeam;
		return this.activeGroups.find((group) => group.id === this.groupID)?.name ?? this.text.allOrganizations;
	}

	async load(): Promise<void> {
		await Promise.all([this.loadDirectory(), this.loadAdminAccess()]);
	}

	async showPeopleBeforeTeams(peopleRead: Promise<UserRecord[]>): Promise<void> {
		const people = await peopleRead;
		if (this.isDisposed || !this.isLoading || people.length === 0) return;
		this.records = people;
		this.isLoading = false;
	}

	async loadDirectory(): Promise<void> {
		if (this.isDisposed) return;
		const generation = ++this.loadGeneration;
		this.isDirectoryDenied = false;
		this.isLoading = !this.hasTeams && this.records.length === 0;
		this.loadErrorMessage = '';
		try {
			const response = await fetchOrganizationDirectory();
			if (this.isDisposed || generation !== this.loadGeneration) return;
			this.applyUsersResponse(response);
			this.hasTeams = true;
			this.areTeamsCurrent = true;
			this.representativeID = response.representativeID ?? '';
			rememberDirectory(this.workspaceScope, { records: this.records, groups: this.groups, representativeID: this.representativeID });
			if (!this.records.some((record) => record.memberID === this.selectedUserID)) this.clearSelection();
		} catch (error) {
			if (this.isDisposed || generation !== this.loadGeneration) return;
			if (error instanceof ToolRefused && (error.status === 401 || error.status === 403)) {
				this.isDirectoryDenied = true;
				forgetLastSeenDirectory();
				this.records = [];
				this.groups = [];
				this.hasTeams = false;
				this.areTeamsCurrent = false;
				this.selectedUserID = '';
				this.editingUserID = '';
				this.isConfirmingDiscard = false;
				this.isAddingGroup = false;
				this.originalProfiles = {};
				this.organizationEdit.cancel();
				this.canManage = false;
				this.editingRecordsByUserID = {};
			}
			this.loadErrorMessage = organizationApiErrorMessage(error, this.text.loadError);
		} finally {
			if (!this.isDisposed && generation === this.loadGeneration) this.isLoading = false;
		}
	}

	async loadAdminAccess(): Promise<void> {
		const email = await signedInEmail();
		if (this.isDisposed) return;
		this.sessionEmail = email;
		if (isSupabaseConfigured()) {
			const role = await supabaseMemberRole();
			if (!this.isDisposed) this.canManage = !this.isDirectoryDenied && role === 'admin';
			return;
		}
		try {
			const session = await fetchAdminSession(this.adminBaseURL, '');
			if (this.isDisposed) return;
			this.canManage = !this.isDirectoryDenied && canManageOrganization(adminSessionRole(session));
		} catch {
			this.canManage = false;
			this.isAddingGroup = false;
		}
	}

	isOwnRecord(record: UserRecord | undefined): boolean {
		if (!record || !this.sessionEmail) return false;
		return record.email.trim().toLowerCase() === this.sessionEmail;
	}

	async saveOwnProfile(profile: OwnOrganizationProfile): Promise<boolean> {
		const record = this.selectedRecord;
		if (!record || !this.isOwnRecord(record)) return false;
		this.isSavingOwnProfile = true;
		this.records = replaceOrganizationRecord(this.records, { ...record, ...profile });
		try {
			const saved = await saveOwnOrganizationProfile(record.memberID, profile);
			this.records = replaceOrganizationRecord(this.records, { ...record, ...saved });
			this.errorMessage = '';
			return true;
		} catch (error) {
			this.records = replaceOrganizationRecord(this.records, record);
			toast.error(organizationApiErrorMessage(error, this.adminPageText.messages.userSaveError));
			return false;
		} finally {
			this.isSavingOwnProfile = false;
		}
	}

	selectGroup(value: string | undefined): void {
		if (this.organizationEdit.isEditing) return;
		const nextGroupID = value === allValue || value === undefined ? '' : value;
		if (nextGroupID === this.groupID) return;
		this.groupID = nextGroupID;
		this.clearSelection();
	}

	selectRecord(record: UserRecord): void {
		if (this.organizationEdit.isEditing) return;
		if (this.editingUserID && this.editingUserID !== record.memberID) this.cancelProfileEdit(this.editingUserID);
		this.errorMessage = '';
		this.selectedUserID = record.memberID;
	}

	clearSelection(): void {
		if (this.selectedUserID && this.editingUserID === this.selectedUserID && this.hasUnsavedProfileEdits()) {
			this.isConfirmingDiscard = true;
			return;
		}
		if (this.selectedUserID && this.editingUserID === this.selectedUserID) this.cancelProfileEdit(this.selectedUserID);
		this.selectedUserID = '';
	}

	keepEditingSelectedProfile(): void {
		this.isConfirmingDiscard = false;
	}

	discardSelectedProfileEdits(): void {
		this.isConfirmingDiscard = false;
		if (this.selectedUserID) this.cancelProfileEdit(this.selectedUserID);
		this.selectedUserID = '';
	}

	editRecord(record: UserRecord): void {
		if (!this.canManage) return;
		this.errorMessage = '';
		this.selectedUserID = record.memberID;
		this.editingUserID = record.memberID;
		this.editingRecordsByUserID = beginOrganizationProfileEdit(this.editingRecordsByUserID, record);
	}

	cancelProfileEdit(memberID: string): void {
		this.errorMessage = '';
		this.removeEditingRecord(memberID);
		if (this.editingUserID === memberID) this.editingUserID = '';
	}

	async saveProfile(memberID: string): Promise<void> {
		const record = this.editingRecordsByUserID[memberID];
		if (!record || !this.canManage || this.isSavingProfile(memberID) || this.hasInvalidSupervisor(record)) return;
		if (!this.isChanged(record)) {
			this.cancelProfileEdit(memberID);
			return;
		}
		const previous = this.records.find((candidate) => candidate.memberID === memberID);
		if (!previous) return;
		this.savingProfileUserIDs = markOrganizationProfileSaving(this.savingProfileUserIDs, memberID);
		this.errorMessage = '';
		this.records = replaceOrganizationRecord(this.records, normalizeOrgProfileRecord(record));
		this.removeEditingRecord(memberID);
		if (this.editingUserID === memberID) this.editingUserID = '';
		try {
			this.applyUsersResponse(await saveOrganizationProfiles([orgProfileUpdate(record)]));
		} catch (error) {
			this.records = replaceOrganizationRecord(this.records, previous);
			this.editingRecordsByUserID = { ...this.editingRecordsByUserID, [memberID]: record };
			if (this.selectedUserID === memberID && !this.editingUserID) this.editingUserID = memberID;
			toast.error(organizationApiErrorMessage(error, this.adminPageText.messages.userSaveError));
		} finally {
			this.savingProfileUserIDs = clearOrganizationProfileSaving(this.savingProfileUserIDs, memberID);
		}
	}

	async addGlobalGroup(): Promise<void> {
		const groupID = await this.addGroup(this.newGroupName, this.newGroupParentID);
		if (!groupID) return;
		this.newGroupName = '';
		this.newGroupParentID = '';
		this.isAddingGroup = false;
	}

	cancelAddGroup(): void {
		if (this.isSavingGroups) return;
		this.newGroupName = '';
		this.newGroupParentID = '';
		this.isAddingGroup = false;
	}

	handleAddGroupOpenChange(nextOpen: boolean): void {
		if (!nextOpen && this.isSavingGroups) return;
		this.isAddingGroup = nextOpen;
		if (!nextOpen) {
			this.newGroupName = '';
			this.newGroupParentID = '';
		}
	}

	beginOrganizationEdit(): void {
		if (!this.canManageTeams || this.organizationEdit.isEditing) return;
		if (this.hasUnsavedProfileEdits()) {
			this.errorMessage = this.adminPageText.organization.unsavedChanges;
			return;
		}
		this.errorMessage = '';
		this.selectedUserID = '';
		this.isAddingGroup = false;
		this.organizationEdit.begin(this.groups);
	}

	cancelOrganizationEdit(): void {
		if (this.isSavingGroups) return;
		this.organizationEdit.cancel();
	}

	moveOrganization(groupID: string, insertionIndex: number, depth: number): void {
		this.organizationEdit.move(groupID, insertionIndex, depth);
	}

	async saveOrganizationEdit(): Promise<void> {
		if (!this.organizationEdit.isEditing || this.isSavingGroups) return;
		if (await this.persistGroups(this.organizationEdit.draftGroups)) this.organizationEdit.cancel();
	}

	get pendingDeleteOrganizationName(): string {
		const groupID = this.organizationEdit.pendingDeleteGroupID;
		return this.organizationEdit.draftGroups.find((group) => group.id === groupID)?.name ?? '';
	}

	async deletePendingOrganization(): Promise<void> {
		const groupID = this.organizationEdit.pendingDeleteGroupID;
		if (!groupID || this.isSavingGroups) return;
		this.isSavingGroups = true;
		this.errorMessage = '';
		try {
			this.applyUsersResponse(await deleteOrganizationGroup(groupID));
			if (this.groupID === groupID) this.groupID = '';
			this.organizationEdit.removeDeleted(groupID);
		} catch (error) {
			this.errorMessage = organizationApiErrorMessage(error, this.adminPageText.messages.userSaveError);
			this.organizationEdit.keepPendingDelete();
		} finally {
			this.isSavingGroups = false;
		}
	}

	private applyUsersResponse(response: UsersResponse, fallbackGroups: OrgGroup[] = []): void {
		const nextGroups = (response.availableGroups ?? fallbackGroups).map((group) => ({ ...group }));
		this.groups = nextGroups;
		if (!response.records) return;
		const records = normalizedOrganizationRecords(response.records);
		if (!records) return;
		this.records = records;
		this.originalProfiles = organizationProfileSnapshots(this.records);
		this.editingRecordsByUserID = reconcileOrganizationProfileEdits(this.editingRecordsByUserID, this.records, nextGroups);
	}

	private isChanged(record: UserRecord): boolean {
		return isOrganizationProfileChanged(record, this.originalProfiles);
	}

	private isSavingProfile(memberID: string): boolean {
		return isOrganizationProfileSaving(this.savingProfileUserIDs, memberID);
	}

	private hasInvalidSupervisor(record: UserRecord): boolean {
		return hasInvalidOrganizationSupervisor(this.records, record);
	}

	private hasUnsavedProfileEdits(): boolean {
		return hasUnsavedOrganizationProfileEdits(this.editingRecordsByUserID, this.originalProfiles);
	}

	private removeEditingRecord(memberID: string): void {
		this.editingRecordsByUserID = removeOrganizationProfileEdit(this.editingRecordsByUserID, memberID);
	}

	private async addGroup(name: string, parentID: string): Promise<string> {
		if (!this.canManageTeams) return '';
		const plan = organizationGroupSavePlan(this.groups, name, parentID, () => crypto.randomUUID());
		if (!plan.groupID || !plan.shouldPersist) return plan.groupID;
		const isPersisted = await this.persistGroups(plan.groups);
		return isPersisted ? plan.groupID : '';
	}

	private async persistGroups(nextGroups: OrgGroup[]): Promise<boolean> {
		this.isSavingGroups = true;
		this.errorMessage = '';
		try {
			this.applyUsersResponse(await saveOrganizationGroups(nextGroups), nextGroups);
			return true;
		} catch (error) {
			this.errorMessage = organizationApiErrorMessage(error, this.adminPageText.messages.userSaveError);
			return false;
		} finally {
			this.isSavingGroups = false;
		}
	}

}

export const allValue = '__all__';
