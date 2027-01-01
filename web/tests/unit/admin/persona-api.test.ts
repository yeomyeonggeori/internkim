import { describe, expect, test } from 'bun:test';
import { identityChangeOf, readAgentIdentity } from '../../../src/routes/settings/persona-api';
import { personaIdentityChangeSchema } from '../../../src/lib/persona/persona-schema';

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
