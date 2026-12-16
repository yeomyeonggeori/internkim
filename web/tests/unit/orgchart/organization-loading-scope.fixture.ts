import { beforeEach, expect, mock, test } from 'bun:test';
import { ToolRefused } from '../../../src/lib/tool-answer';
import { adminText } from '../../../src/routes/admin/text';
import { organizationDirectoryText } from '../../../src/routes/organization/text';
import { forgetLastSeenDirectory, lastSeenDirectory, rememberDirectory } from '../../../src/routes/organization/organization-last-seen';
import type { OrgGroup, UsersResponse } from '../../../src/lib/organization/types';

Object.assign(globalThis, { $state: <Value>(value: Value) => value, $derived: <Value>(value: Value) => value });
const directory: UsersResponse = { records: [{ memberID: 'sample-member', name: '이샘플', email: 'sample@example.com', handle: 'sample' }], availableGroups: [] };
let read: () => Promise<UsersResponse>;
let role: () => Promise<string>;
let savedGroups: OrgGroup[][] = [];
mock.module('../../../src/routes/organization/organization-api', () => ({ fetchOrganizationDirectory: () => read(), organizationApiErrorMessage: (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback, deleteOrganizationGroup: async () => directory, saveOrganizationGroups: async (groups: OrgGroup[]) => { savedGroups.push(groups); return { ...directory, availableGroups: groups }; }, saveOrganizationProfiles: async () => directory, saveOwnOrganizationProfile: async () => ({}) }));
mock.module('$lib/supabase-session', () => ({ isSupabaseConfigured: () => true, supabaseMemberRole: () => role() }));
mock.module('$lib/signed-in-email', () => ({ signedInEmail: async () => 'sample@example.com' }));
mock.module('svelte-sonner', () => ({ toast: { error: () => {} } }));
const { OrganizationDirectoryController } = await import('../../../src/routes/organization/organization-directory-controller.svelte');
const controllerFor = (scope: string) => new OrganizationDirectoryController('/admin/api', organizationDirectoryText.ko, adminText.ko, () => 'ko', scope);

beforeEach(() => { forgetLastSeenDirectory(); read = async () => directory; role = async () => 'admin'; savedGroups = []; });

test('only the same resolved company, member and role can reuse a directory snapshot', () => {
	rememberDirectory('company-a/member-a/admin', { records: directory.records ?? [], groups: [], representativeID: '' });
	expect(controllerFor('company-a/member-a/admin').records).toEqual(directory.records ?? []);
	for (const scope of ['company-b/member-a/admin', 'company-a/member-b/admin', 'company-a/member-a/member', '']) {
		const controller = controllerFor(scope);
		expect(controller.records).toEqual([]);
		expect(controller.isLoading).toBe(true);
	}
});

test('a disposed directory read cannot repopulate the last-seen cache', async () => {
	const gate = Promise.withResolvers<UsersResponse>();
	read = () => gate.promise;
	const controller = controllerFor('company-a/member-a/admin');
	const loading = controller.loadDirectory();
	controller.dispose();
	gate.resolve(directory);
	await loading;
	expect(controller.records).toEqual([]);
	expect(lastSeenDirectory('company-a/member-a/admin')).toBeNull();
});

test('an old denied read does not clear a newer completed same-scope request', async () => {
	const gate = Promise.withResolvers<UsersResponse>();
	read = () => gate.promise;
	const controller = controllerFor('company-a/member-a/admin');
	const older = controller.loadDirectory();
	read = async () => directory;
	await controller.loadDirectory();
	const latestRecords = structuredClone(controller.records);
	gate.reject(new ToolRefused('Old read denied', 'denied', 403));
	await older;
	expect(controller.records).toEqual(latestRecords);
	expect(controller.errorMessage).toBe('');
	expect(lastSeenDirectory('company-a/member-a/admin')?.records).toEqual(latestRecords);
});

test('a person chosen while the directory is read stays chosen once the read lands', async () => {
	rememberDirectory('company-a/member-a/admin', { records: directory.records ?? [], groups: [], representativeID: '' });
	const gate = Promise.withResolvers<UsersResponse>();
	read = () => gate.promise;
	const controller = controllerFor('company-a/member-a/admin');
	const loading = controller.loadDirectory();
	controller.selectRecord(controller.records[0]);
	gate.resolve(directory);
	await loading;
	expect(controller.selectedUserID).toBe('sample-member');
});

test('a chosen person the new read no longer lists is let go', async () => {
	const controller = controllerFor('company-a/member-a/admin');
	controller.selectedUserID = 'departed-member';
	await controller.loadDirectory();
	expect(controller.selectedUserID).toBe('');
});

test('a current denied read discards selection, edits and the matching cached snapshot', async () => {
	const controller = controllerFor('company-a/member-a/admin');
	await controller.loadDirectory();
	controller.selectedUserID = 'sample-member';
	controller.editingUserID = 'sample-member';
	controller.isConfirmingDiscard = true;
	controller.isAddingGroup = true;
	controller.organizationEdit.begin([]);
	read = async () => { throw new ToolRefused('Access refused', 'denied', 403); };
	await controller.loadDirectory();
	expect(controller.records).toEqual([]);
	expect(controller.selectedUserID).toBe('');
	expect(controller.editingUserID).toBe('');
	expect(controller.isConfirmingDiscard).toBe(false);
	expect(controller.isAddingGroup).toBe(false);
	expect(controller.organizationEdit.isEditing).toBe(false);
	expect(lastSeenDirectory('company-a/member-a/admin')).toBeNull();
});

test('a role answer arriving after a directory denial cannot re-enable management', async () => {
	const gate = Promise.withResolvers<string>();
	role = () => gate.promise;
	read = async () => { throw new ToolRefused('Access refused', 'denied', 401); };
	const controller = controllerFor('company-a/member-a/admin');
	const loading = controller.load();
	await Promise.resolve();
	gate.resolve('admin');
	await loading;
	expect(controller.canManage).toBe(false);
});

const rememberedTeam: OrgGroup = { id: 'remembered-team', name: '기억된 팀' };
const addedTeam: OrgGroup = { id: 'added-team', name: '새로 생긴 팀' };

function controllerRememberingOneTeam() {
	rememberDirectory('company-a/member-a/admin', { records: directory.records ?? [], groups: [rememberedTeam], representativeID: '' });
	return controllerFor('company-a/member-a/admin');
}

test('a remembered team list is shown but cannot be edited or added to before the current one arrives', async () => {
	const gate = Promise.withResolvers<UsersResponse>();
	read = () => gate.promise;
	const controller = controllerRememberingOneTeam();
	const loading = controller.load();
	await controller.loadAdminAccess();
	expect(controller.canManage).toBe(true);
	expect(controller.hasTeams).toBe(true);
	expect(controller.groups).toEqual([rememberedTeam]);
	expect(controller.canManageTeams).toBe(false);
	controller.beginOrganizationEdit();
	expect(controller.organizationEdit.isEditing).toBe(false);
	controller.newGroupName = '기획팀';
	await controller.addGlobalGroup();
	expect(savedGroups).toEqual([]);

	gate.resolve({ ...directory, availableGroups: [rememberedTeam, addedTeam] });
	await loading;
	expect(controller.canManageTeams).toBe(true);
	controller.beginOrganizationEdit();
	await controller.saveOrganizationEdit();
	expect(savedGroups).toEqual([[rememberedTeam, addedTeam]]);
});

test('a failed team read leaves the remembered teams visible and closed to editing', async () => {
	read = async () => { throw new Error('offline'); };
	const controller = controllerRememberingOneTeam();
	await controller.load();
	expect(controller.groups).toEqual([rememberedTeam]);
	expect(controller.errorMessage).toBe('offline');
	expect(controller.canManageTeams).toBe(false);
});
