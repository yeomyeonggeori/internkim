import { describe, expect, test } from 'bun:test';
import { identityChangeOf, profileChangeOf, readAgentIdentity } from '../../../src/routes/settings/persona-api';
import { personaIdentityChangeSchema, personaProfileChangeSchema } from '../../../src/lib/persona/persona-schema';
import { draftToUser, userToDraft } from '../../../src/lib/persona/user-draft';

describe('agent identity schema', () => {
	test('preserves canonical names and editable fields', () => {
		expect(readAgentIdentity({ schemaVersion: 1, names: ['샘플'], handle: 'sample', role: '업무 지원', introduction: '안녕하세요.' })).toEqual({ schemaVersion: 1, names: ['샘플'], handle: 'sample', role: '업무 지원', introduction: '안녕하세요.' });
	});

	test('leaves out the creature and emoji a host from before their retirement still answers', () => {
		expect(readAgentIdentity({ schemaVersion: 1, names: ['샘플'], creature: 'helper', emoji: '🌱' })).toEqual({ schemaVersion: 1, names: ['샘플'] });
	});

	test('rejects missing primary name', () => {
		expect(() => readAgentIdentity({ schemaVersion: 1, names: [] })).toThrow();
	});

	test('saves the identity as a change persona_identity_update accepts', () => {
		const identity = readAgentIdentity({ schemaVersion: 1, names: ['샘플', 'Sample'], handle: 'sample', role: '업무 지원', introduction: '안녕하세요.' });
		const change = identityChangeOf(identity);
		expect(change).toEqual({ names: ['샘플', 'Sample'], handle: 'sample', role: '업무 지원', introduction: '안녕하세요.' });
		expect(personaIdentityChangeSchema.safeParse(change).success).toBe(true);
	});
});

describe('my agent settings saved through persona_profile_update', () => {
	test('a field the person emptied is cleared, not kept', () => {
		const saved = { schemaVersion: 1 as const, callMe: '샘플 님', about: '예시 소개', preferences: ['짧게'], language: { default: 'ko' } };
		const draft = { ...userToDraft(saved), about: '', preferencesText: '' };
		const change = profileChangeOf(draftToUser(draft));
		expect(change.about).toBeUndefined();
		expect(change.clear).toContain('about');
		expect(change.clear).toContain('preferences');
		expect(change.clear).not.toContain('callMe');
		expect(personaProfileChangeSchema.safeParse(change).success).toBe(true);
	});

	test('a document with every field set clears nothing', () => {
		const user = { schemaVersion: 1 as const, callMe: '샘플 님', about: '예시', preferences: ['짧게'], tone: { register: 'formal' }, language: { default: 'ko' }, morningBriefing: { enabled: true, time: '08:00' }, weeklyReport: { enabled: true, day: 'friday', time: '12:00' } };
		expect(profileChangeOf(user)).toEqual({ callMe: '샘플 님', about: '예시', preferences: ['짧게'], tone: { register: 'formal' }, language: { default: 'ko' }, morningBriefing: { enabled: true, time: '08:00' }, weeklyReport: { enabled: true, day: 'friday', time: '12:00' } });
	});
});
