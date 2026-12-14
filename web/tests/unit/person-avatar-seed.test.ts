import { describe, expect, test } from 'bun:test';
import { canonicalPersonSeed, createAvatarIdentityIndex, personAvatarSeed } from '../../src/lib/person-avatar-seed';

describe('personAvatarSeed', () => {
	test('uses the email so the same person looks identical on every surface', () => {
		expect(personAvatarSeed('Kim@Example.com', 'kim-intern', '김철수')).toBe(
			personAvatarSeed('kim@example.com', 'person-42', '김철수')
		);
	});

	test('falls back to the caller seed, then the name', () => {
		expect(personAvatarSeed('', 'conversation-7', '김철수')).toBe('conversation-7');
		expect(personAvatarSeed('', '', '김철수')).toBe('김철수');
		expect(personAvatarSeed('', '', '')).toBe('?');
	});
});

describe('canonicalPersonSeed', () => {
	const index = createAvatarIdentityIndex({
		memberOfEmail: new Map([['sample@example.com', 'member-1']]),
		memberOfExternal: new Map([['ext-1', 'member-1'], ['ext-legacy', 'member-1']])
	});

	test('resolves email, memberID, and externalID to the same canonical email seed', () => {
		const byEmail = canonicalPersonSeed({ email: 'Sample@Example.com' }, index);
		const byMember = canonicalPersonSeed({ memberID: 'member-1' }, index);
		const byExternal = canonicalPersonSeed({ externalID: 'ext-1' }, index);
		const byLegacyExternal = canonicalPersonSeed({ externalID: 'ext-legacy' }, index);

		expect(byEmail).toBe('sample@example.com');
		expect(byMember).toBe('sample@example.com');
		expect(byExternal).toBe('sample@example.com');
		expect(byLegacyExternal).toBe('sample@example.com');
	});

	test('keeps memberID and externalID stable before the directory loads or for external contacts', () => {
		expect(canonicalPersonSeed({ memberID: 'member-1', externalID: 'ext-1' }, null)).toBe('member-1');
		expect(canonicalPersonSeed({ externalID: 'guest-9' }, index)).toBe('guest-9');
		expect(canonicalPersonSeed({}, index)).toBe('');
	});
});
