import { describe, expect, test } from 'bun:test';
import { ownProcessTimeoutMilliseconds, runInItsOwnProcess } from '../../support/in-its-own-process';

async function outcome(...scenario: string[]): Promise<unknown> {
	return JSON.parse(await runInItsOwnProcess(new URL('./remembered-settings.fixture.ts', import.meta.url), 'browser', ...scenario));
}

describe('a remembered document is shown but not editable until this visit has read it', () => {
	test('leave policy', async () => {
		expect(await outcome('leave-policy')).toEqual({
			remembered: { showsOld: true, showsNew: false, canRename: false, canAdd: false, canChangeTracking: false },
			fresh: { showsOld: false, showsNew: true, canRename: true, canAdd: true, canChangeTracking: true }
		});
	}, ownProcessTimeoutMilliseconds);

	test('agent identity', async () => {
		expect(await outcome('identity')).toEqual({
			remembered: { role: '지난 일', canEdit: false },
			after: { role: '새 일', canEdit: true }
		});
		expect(await outcome('identity', 'refused')).toEqual({
			remembered: { role: '지난 일', canEdit: false },
			after: { role: '지난 일', canEdit: false }
		});
	}, ownProcessTimeoutMilliseconds);

	test('circle membership', async () => {
		expect(await outcome('circles')).toEqual({
			remembered: { shown: true, canChoose: false, canEditCircle: false },
			fresh: { shown: true, canChoose: true, canEditCircle: true }
		});
	}, ownProcessTimeoutMilliseconds);
});

describe('a refused read ends its placeholders for good', () => {
	test('leave policy after Add is pressed', async () => {
		expect(await outcome('leave-policy-refused')).toEqual({ pendingSkeletons: true, skeletons: 0, saysWhy: '휴가 설정을 불러오지 못했습니다.' });
	}, ownProcessTimeoutMilliseconds);

	test('circles whose categories were refused', async () => {
		expect(await outcome('circles-room-refused')).toEqual({ pendingSkeletons: true, shown: true, skeletons: 0, saysWhy: '자료를 불러오지 못했습니다.' });
	}, ownProcessTimeoutMilliseconds);

	test('company fields after a field is published', async () => {
		expect(await outcome('company-fields')).toEqual({ pendingSkeletons: true, changes: ['dataroom_publication_update'], skeletons: 0, saysWhy: '회사 정보를 불러오지 못했습니다.' });
	}, ownProcessTimeoutMilliseconds);
});

test('a holiday saved before the list was read is never remembered as the whole list', async () => {
	const wholeList = { rememberedBeforeTheAnswer: null, shown: ['listed', 'added'], remembered: ['listed', 'added'] };
	expect(await outcome('holidays')).toEqual(wholeList);
	expect(await outcome('holidays', 'refused')).toEqual(wholeList);
}, ownProcessTimeoutMilliseconds);

test('what one company answered is forgotten when the member belongs to another', async () => {
	expect(await outcome('another-company')).toEqual({ sameCompany: 'company a', anotherCompany: null });
}, ownProcessTimeoutMilliseconds);
