import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { learnedSkillStates, learnedSkillTrialRoles, learnedSkillTrialVerdicts } from '../../src/lib/persona/learned-skill';

function learningSource(name: string): string {
	return readFileSync(new URL(`../../../.dependency/blueclaw/internal/learning/${name}`, import.meta.url), 'utf8');
}

function constantValues(source: string, prefix: string): string[] {
	return [...source.matchAll(new RegExp(`\\b${prefix}\\w+\\s*=\\s*"([^"]+)"`, 'g'))].map((match) => match[1]).sort();
}

describe('the learned skill vocabulary is the runtime one', () => {
	test('states', () => {
		const screenStates: string[] = [...learnedSkillStates];
		expect(screenStates.sort()).toEqual(constantValues(learningSource('store.go'), 'State'));
	});

	test('trial roles and verdicts', () => {
		const rehearsal = learningSource('rehearsal.go');
		const screenRoles: string[] = [...learnedSkillTrialRoles];
		const screenVerdicts: string[] = [...learnedSkillTrialVerdicts];
		expect(screenRoles.sort()).toEqual(constantValues(rehearsal, 'TrialRole'));
		expect(screenVerdicts.sort()).toEqual(constantValues(rehearsal, 'Verdict'));
	});
});
