import { describe, expect, test } from 'bun:test';
import { readLearnedSkillInventory, versionsOf } from '../../../src/routes/admin/learned-skills-api';

describe('learned skill inventory', () => {
	test('keeps valid skills and reports malformed entries', () => {
		const inventory = readLearnedSkillInventory({
			skills: [{ id: 'skill:one', version: 2, audience: 'company', description: 'Purpose', instruction: 'Do the work.', evidenceIDs: [], verification: 'evidence-reviewed', status: 'active', state: 'unverified', protected: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }, { id: 'skill:two', version: 3 }],
			activeCount: 1,
			activeLimit: 20
		});
		expect(inventory.skills).toHaveLength(1);
		expect(inventory.skills[0]?.id).toBe('skill:one');
		expect(inventory.invalidSkillCount).toBe(1);
		expect(inventory.activeCount).toBe(1);
		expect(inventory.activeLimit).toBe(20);
	});

	test('rejects an invalid response instead of presenting an empty successful list', () => {
		expect(() => readLearnedSkillInventory({ skills: 'unavailable' })).toThrow('malformed');
	});

	test('rejects skills with missing required fields while preserving valid entries', () => {
		const inventory = readLearnedSkillInventory({ skills: [{ id: 'skill:one', version: 1, audience: 'company', description: 'Purpose', instruction: 'Do the work.', evidenceIDs: [], verification: 'evidence-reviewed', status: 'active', state: 'unverified', protected: false, createdAt: '2026-01-01', updatedAt: '2026-01-01' }, { id: 'skill:two', version: 2, audience: 'company' }] });
		expect(inventory.skills.map((skill) => skill.id)).toEqual(['skill:one']);
		expect(inventory.invalidSkillCount).toBe(1);
	});

	test('reads why a skill was adopted and refuses a state the screen cannot place', () => {
		const adopted = { id: 'skill:adopted', version: 1, audience: 'person:a', description: 'Follow-ups', instruction: 'Steps.', evidenceIDs: ['task-1'], verification: 'rehearsed', status: 'active', state: 'offered', protected: false, createdAt: '2026-01-01', updatedAt: '2026-01-01', trials: [{ taskID: 'task-1', role: 'evidence', verdict: 'helped', reason: '후속조치로 기록했습니다.' }] };
		const inventory = readLearnedSkillInventory({ skills: [adopted, { ...adopted, id: 'skill:odd', state: 'paused' }, { ...adopted, id: 'skill:odd-trial', trials: [{ taskID: 'task-2', role: 'evidence', verdict: 'maybe', reason: '' }] }] });
		expect(inventory.skills.map((skill) => skill.id)).toEqual(['skill:adopted']);
		expect(inventory.skills[0]?.trials).toEqual([{ taskID: 'task-1', role: 'evidence', verdict: 'helped', reason: '후속조치로 기록했습니다.' }]);
		expect(inventory.invalidSkillCount).toBe(2);
	});

	test('shows the history of the skill that was opened, although the company computer answers with every skill', () => {
		const skill = { id: 'skill:opened', version: 1, audience: 'company', description: 'Purpose', instruction: 'Do the work.', evidenceIDs: [], verification: 'rehearsed', status: 'active', state: 'offered', protected: false, createdAt: '2026-01-01', updatedAt: '2026-01-01' };
		const answered = { skills: [skill, { ...skill, id: 'skill:other' }, { ...skill, version: 2 }] };
		expect(versionsOf('skill:opened', answered).map(({ id, version }) => [id, version])).toEqual([['skill:opened', 1], ['skill:opened', 2]]);
	});
});
