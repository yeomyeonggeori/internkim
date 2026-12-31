import { expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../support/in-its-own-process';

async function outcome(scenario: string) {
	return JSON.parse(await runInItsOwnProcess(new URL('./controls-wait-for-answers.fixture.ts', import.meta.url), 'browser', scenario));
}

test('an approval is decidable only once this load has shown its question', async () => {
	expect(await outcome('approvals')).toEqual({
		shownQuestion: true,
		rememberedQuestion: { isShown: true, isPressable: false },
		secondQuestion: true,
		unreadQuestion: { approve: false, reject: false },
		refusedQuestion: { approve: false, reject: false }
	});
}, ownProcessTimeoutMilliseconds);

test('a run detail takes no second decision until it has read the run again', async () => {
	expect(await outcome('runDetail')).toEqual({ shownQuestion: true, afterDeciding: false, afterRefusedRead: false });
}, ownProcessTimeoutMilliseconds);

test('a remembered schedule stays on screen but is edited only after a fresh answer', async () => {
	expect(await outcome('schedules')).toEqual({
		remembered: { isShown: true, canEdit: false, canDelete: true },
		refused: { isShown: true, canEdit: false },
		answered: { isShown: true, canEdit: true }
	});
}, ownProcessTimeoutMilliseconds);

test('revoking a link after the circles were refused reads the circles again', async () => {
	expect(await outcome('shareLinks')).toEqual({ isRefusalShown: true, skeletons: 0, canCreate: true });
}, ownProcessTimeoutMilliseconds);

test('a remembered run without a cost waits for the answer, which also fills the daily costs', async () => {
	expect(await outcome('runCosts')).toEqual({ remembered: ['pending', '$1.50'], answered: ['—', '$1.50'], isDailyCostShown: true });
}, ownProcessTimeoutMilliseconds);
