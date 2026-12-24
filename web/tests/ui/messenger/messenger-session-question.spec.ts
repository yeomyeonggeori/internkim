import { expect, test, type Locator, type Page } from '@playwright/test';
import { everyScreen, phoneWidth } from '../support/screen-widths';
import { mockDeviceMessenger } from './messenger-device-mock';

const reader = { id: 'person-reader', name: '이샘플', email: 'reader@example.com' };
const agent = { id: 'person-agent', name: '김인턴', email: 'agent@example.com' };

type Option = { key: string; label: string; isRecommended: boolean };

const meetingTimes: Option[] = [
	{ key: 'tuesday', label: '화요일 오전 10시', isRecommended: true },
	{ key: 'wednesday', label: '수요일 오후 3시', isRecommended: false },
	{ key: 'thursday', label: '목요일 오후 4시, 최견본님은 화상으로 참석', isRecommended: false }
];

const approvalOptions: Option[] = [
	{ key: 'approve', label: '', isRecommended: false },
	{ key: 'reject', label: '', isRecommended: false }
];

function questionOf(kind: 'choice' | 'approval', text: string, options: Option[]) {
	return {
		id: 'message-question',
		threadRootId: 'message-root',
		sender: agent,
		text,
		sentAt: '2026-10-06T01:01:00Z',
		interaction: { interactionID: 'interaction-question', kind, targetID: reader.id, targetName: reader.name, options }
	};
}

const choice = questionOf('choice', '언제로 잡을까요?\n\n1. 화요일 오전 10시\n2. 수요일 오후 3시\n3. 목요일 오후 4시, 최견본님은 화상으로 참석', meetingTimes);
const approval = questionOf('approval', '박예시님께 알릴까요?', approvalOptions);

async function openSession(page: Page, question: object, width: number): Promise<Locator> {
	const root = { id: 'message-root', sender: reader, text: '다음 주 회의 잡아줘', sentAt: '2026-10-06T01:00:00Z' };
	await mockDeviceMessenger(page, reader, [{ id: 'channel-agent', name: '김인턴', kind: 'dm', isWithTheAgent: true }], [root, question]);
	await page.setViewportSize({ width, height: 900 });
	await page.goto('/assistant?session=message-root');
	return page.locator('[data-message-id="message-question"]');
}

async function boxOf(locator: Locator) {
	const box = await locator.boundingBox();
	if (!box) throw new Error('expected the element to be drawn');
	return box;
}

for (const width of everyScreen) {
	test(`a session's choices stand in a frame that starts where its question starts, at ${width}px`, async ({ page }) => {
		const question = await openSession(page, choice, width);
		const options = question.getByRole('listitem').getByRole('button');
		await expect(options).toHaveText([/화요일 오전 10시.*추천/s, /수요일 오후 3시/, /목요일 오후 4시, 최견본님은 화상으로 참석/]);

		const questionLine = await boxOf(question.getByText('언제로 잡을까요?'));
		const frame = await boxOf(question.locator('[data-slot="choice-card"]'));
		expect(frame.x).toBe(questionLine.x);
		expect(frame.x + frame.width).toBeLessThanOrEqual(questionLine.x + questionLine.width);
		expect((await boxOf(options.first())).width).toBeLessThanOrEqual(448);
	});

	test(`a session's approval offers its two buttons side by side under the question, at ${width}px`, async ({ page }) => {
		const question = await openSession(page, approval, width);
		const reject = await boxOf(question.getByRole('button', { name: '거절' }));
		const approve = await boxOf(question.getByRole('button', { name: '승인' }));

		expect(reject.x).toBe((await boxOf(question.getByText('박예시님께 알릴까요?'))).x);
		expect(approve.y).toBe(reject.y);
		expect(approve.x - (reject.x + reject.width)).toBe(8);
		expect(approve.width).toBeLessThan(120);
		if (width === phoneWidth) expect(approve.height).toBeGreaterThanOrEqual(44);
	});
}
