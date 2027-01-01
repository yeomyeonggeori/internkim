import { describe, expect, test } from 'bun:test';
import { personaProfileChangeSchema } from '../../../src/lib/persona/persona-schema';
import { profileChangeOf, toneTraitLimit, userToDraft } from '../../../src/lib/persona/user-draft';

describe('user draft', () => {
	test('a stored profile comes back as the change that would write it, without what the form does not show', () => {
		const shown = {
			callMe: '샘플님',
			about: '예시 소개',
			preferences: ['Give me the command first.'],
			tone: { register: 'casual', traits: ['calm'] },
			language: { default: 'en' }
		};
		const stored = {
			...shown,
			schemaVersion: 1 as const,
			morningBriefing: { enabled: false, time: '09:30' },
			weeklyReport: { enabled: false, day: 'thursday', time: '17:30' }
		};
		expect(profileChangeOf(userToDraft(stored))).toEqual(shown);
	});

	test('what the person emptied is sent empty, in a change the tool accepts', () => {
		const draft = { ...userToDraft({ schemaVersion: 1, language: { default: 'ko' } }), callMe: ' ', about: '', preferencesText: '\n', traits: [] };
		const change = profileChangeOf(draft);
		expect(change).toEqual({ callMe: '', about: '', preferences: [], tone: { register: 'formal', traits: [] }, language: { default: 'ko' } });
		expect(personaProfileChangeSchema.safeParse(change).success).toBe(true);
	});

	test('legacy korean traits become canonical tokens and unknown traits survive', () => {
		const draft = userToDraft({
			schemaVersion: 1,
			tone: { register: 'polite', traits: ['차분한', '또렷한', '간결한', '따뜻한', 'stoic'] }
		});
		expect(draft.traits).toEqual(['calm', 'clear', 'concise', 'warm', 'stoic']);
	});

	test('the trait limit the user schema sets caps what a draft emits', () => {
		const draft = userToDraft({ schemaVersion: 1 });
		draft.traits = ['calm', 'warm', 'clear', 'concise', 'direct', 'playful', 'meticulous'];
		expect(profileChangeOf(draft).tone?.traits).toHaveLength(toneTraitLimit);
	});
});
