import type { OrgGroup } from '$lib/organization/types';
import { moveOrganizationOrganization } from './organization-tree-model';

export class OrganizationOrganizationEditController {
	isEditing = $state(false);
	draftGroups = $state<OrgGroup[]>([]);
	pendingDeleteGroupID = $state('');

	begin(groups: OrgGroup[]): void {
		this.draftGroups = groups.map((group) => ({ ...group }));
		this.isEditing = true;
	}

	move(draggedGroupID: string, insertionIndex: number, requestedDepth: number): void {
		if (!this.isEditing) return;
		this.draftGroups = moveOrganizationOrganization(this.draftGroups, draggedGroupID, insertionIndex, requestedDepth);
	}

	requestDelete(groupID: string): void {
		if (!this.isEditing) return;
		this.pendingDeleteGroupID = groupID;
	}

	keepPendingDelete(): void {
		this.pendingDeleteGroupID = '';
	}

	removeDeleted(groupID: string): void {
		const parentID = this.draftGroups.find((group) => group.id === groupID)?.parentID;
		this.draftGroups = this.draftGroups
			.filter((group) => group.id !== groupID)
			.map((group) => (group.parentID === groupID ? { id: group.id, name: group.name, ...(parentID ? { parentID } : {}) } : group));
		this.pendingDeleteGroupID = '';
	}

	cancel(): void {
		this.draftGroups = [];
		this.pendingDeleteGroupID = '';
		this.isEditing = false;
	}
}
