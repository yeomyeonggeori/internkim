import { describe, expect, test } from 'bun:test';
import { approvalByEffect, requiresApproval } from '../../../src/lib/server/public-api/catalog/definition';
import { CapabilitySideEffect } from '../../../src/lib/server/public-api/catalog/protocol';
import { buildCapabilityToolCatalog } from '../../../src/lib/server/public-api/catalog/tools';

const protocolVersion = 'test';

describe('an effect decides whether a call waits for the requester', () => {
	test('only reaching somebody and losing something wait', () => {
		const waiting = Object.values(CapabilitySideEffect).filter(approvalByEffect);
		expect(waiting.toSorted()).toEqual([CapabilitySideEffect.Destructive, CapabilitySideEffect.ExternalSend].toSorted());
	});

	test('a tool without an override follows its effect', () => {
		expect(requiresApproval({ name: 'sample_send', sideEffect: CapabilitySideEffect.ExternalSend })).toBe(true);
		expect(requiresApproval({ name: 'sample_write', sideEffect: CapabilitySideEffect.WorkspaceWrite })).toBe(false);
	});

	test('an override with a reason decides against its effect either way', () => {
		const because = 'a fact the effect cannot say';
		expect(requiresApproval({ name: 'sample_write', sideEffect: CapabilitySideEffect.WorkspaceWrite, approval: { required: true, because } })).toBe(true);
		expect(requiresApproval({ name: 'sample_send', sideEffect: CapabilitySideEffect.ExternalSend, approval: { required: false, because } })).toBe(false);
	});

	test('an override that repeats its effect is refused, so it cannot drift from it', () => {
		expect(() => requiresApproval({ name: 'sample_send', sideEffect: CapabilitySideEffect.ExternalSend, approval: { required: true, because: 'it sends' } })).toThrow(/sample_send overrides its approval with what its external_send effect already decides/);
	});

	test('an override without a reason is refused', () => {
		expect(() => requiresApproval({ name: 'sample_write', sideEffect: CapabilitySideEffect.WorkspaceWrite, approval: { required: true, because: ' ' } })).toThrow(/sample_write overrides its approval without saying why/);
	});
});

describe('the catalog asks before what cannot be taken back and nothing else', () => {
	const approvalOf = new Map(buildCapabilityToolCatalog(protocolVersion).tools.map((tool) => [tool.name, tool.requiresApproval === true]));

	test.each([
		['attendance_add', false],
		['attendance_update', false],
		['attendance_delete', false],
		['leave_grant_set', false],
		['task_update', false],
		['message_send', true],
		['mail_message_send', true],
		['person_invite', true],
		['channel_member_add', true],
		['circle_member_update', true],
		['message_delete', true],
		['task_delete', true],
		['channel_owner_update', true],
		['schedule_create', true],
		['company_settings_update', true],
		['attendance_work_policy_set', true],
		['crm_opportunity_move', false],
		['browser_click', false]
	])('%s waits for approval: %p', (name, isWaiting) => {
		expect(approvalOf.get(name)).toBe(isWaiting);
	});
});
