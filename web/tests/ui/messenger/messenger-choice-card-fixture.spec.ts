import { expect, test, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';
import { everyScreen } from '../support/screen-widths';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const readerMemberID = '10000000-0000-4000-8000-000000000001';

const conversations = [
	{ id: 'channel-1', name: '광장', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-reader', 'pk-park', 'pk-agent'] }
];

const people = [
	{ externalID: 'pk-reader', name: '이샘플' },
	{ externalID: 'pk-park', name: '박예시' }
];

const members = [
	{ id: readerMemberID, name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true },
	{ id: '30000000-0000-4000-8000-000000000002', name: '박예시', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false }
];

const timeOptions = [
	{ key: 'morning', label: '오전 10시', isRecommended: true },
	{ key: 'afternoon', label: '오후 3시', isRecommended: false }
];

const approvalOptions = [
	{ key: 'approve', label: '', isRecommended: false },
	{ key: 'reject', label: '', isRecommended: false }
];

function agentMessage(id: string, minute: number, fields: Record<string, unknown>) {
	return {
		id,
		conversationID: 'channel-1',
		authorExternalID: 'pk-agent',
		postedAt: `2026-10-06T01:${String(minute).padStart(2, '0')}:00.000Z`,
		reactions: [],
		attachments: [],
		...fields
	};
}

function approvalFor(interactionID: string, targetExternalID: string, resolution?: { key?: string }) {
	return { interactionID, kind: 'approval', targetExternalID, options: approvalOptions, resolution };
}

class ChoiceCardFixture extends WorkspaceLoadingFixture {
	readonly sent: Record<string, unknown>[] = [];
	readonly replies: Record<string, unknown>[] = [];
	readerResolution: { key?: string } | undefined;
	isRefusingToSend = false;

	messages() {
		return [
			agentMessage('resolved', 1, {
				body: '어느 회의실로 잡을까요?\n\n1. 3층\n2. 5층',
				ask: {
					interactionID: 'interaction-resolved',
					kind: 'choice',
					targetExternalID: 'pk-reader',
					options: [
						{ key: 'third', label: '3층', isRecommended: false },
						{ key: 'fifth', label: '5층', isRecommended: false }
					],
					resolution: { key: 'fifth' }
				}
			}),
			agentMessage('own-words', 2, {
				body: '자료는 어디에 둘까요?\n\n1. 공유 폴더\n2. 데이터룸',
				ask: {
					interactionID: 'interaction-own-words',
					kind: 'choice',
					targetExternalID: 'pk-reader',
					options: [
						{ key: 'shared', label: '공유 폴더', isRecommended: false },
						{ key: 'dataroom', label: '데이터룸', isRecommended: false }
					],
					resolution: {}
				}
			}),
			agentMessage('failed', 3, { body: '일정을 만들지 못했어요. 캘린더 연결을 확인해 주세요.', isFailure: true }),
			agentMessage('approval-resolved', 4, {
				body: '지난주 회의록을 지울까요?',
				ask: approvalFor('interaction-approval-resolved', 'pk-reader', { key: 'reject' })
			}),
			agentMessage('asks-park', 5, {
				body: '박예시님, 견적서를 거래처에 보낼까요?',
				ask: approvalFor('interaction-park', 'pk-park')
			}),
			agentMessage('approval-reader', 6, {
				body: '박예시님께 이렇게 보낼까요?\n\n> 내일 회의를 10시로 옮겨요',
				ask: approvalFor('interaction-approval-reader', 'pk-reader')
			}),
			agentMessage('approval-review', 7, {
				body: [
					'캘린더 플러그인을 설치할까요? 일정 조회는 묻지 않고, 일정 만들기는 매번 묻습니다.',
					'',
					'<details>',
					'<summary>설치 내역</summary>',
					'',
					'```',
					'commit: 0123456789abcdef0123456789abcdef01234567',
					'server calendar at https://calendar.example.com/mcp',
					'```',
					'',
					'</details>'
				].join('\n'),
				ask: approvalFor('interaction-approval-review', 'pk-reader')
			}),
			agentMessage('approval-plugin', 9, {
				body: [
					'Google Workspace 플러그인을 설치할까요? 메일과 문서 읽기는 묻지 않고, 메일 보내기는 매번 묻습니다.',
					'',
					'<details>',
					'<summary>Google Workspace 상세 정보</summary>',
					'',
					'```',
					'commit: 89abcdef0123456789abcdef0123456789abcdef',
					'server google-workspace at https://workspace.example.com/mcp',
					'scopes: gmail.readonly, gmail.send, drive.readonly, calendar.events',
					'accepted: gmail_search, gmail_read, drive_search, drive_read, calendar_list',
					'not accepted: gmail_delete, drive_share',
					'schema gmail_send adapted: removed oneOf at properties.attachments.items, flattened properties.headers.additionalProperties into string map, dropped format: email from properties.to.items',
					'```',
					'',
					'</details>'
				].join('\n'),
				ask: approvalFor('interaction-approval-plugin', 'pk-reader')
			}),
			agentMessage('failed-transient', 10, {
				body: 'model gateway returned 503: upstream connect error or disconnect/reset before headers. reset reason: connection timeout',
				isFailure: true,
				isRawFailure: true,
				failureCause: 'transient'
			}),
			agentMessage('failed-administrator', 11, {
				body: 'model provider returned 401: invalid api key for model route default',
				isFailure: true,
				isRawFailure: true,
				failureCause: 'administrator'
			}),
			agentMessage('failed-usage-limit', 12, {
				body: 'usage limit reached: monthly token budget exhausted',
				isFailure: true,
				isRawFailure: true,
				failureCause: 'usage_limit'
			}),
			agentMessage('failed-no-credits', 13, {
				body: 'billing returned 402: company credit balance is zero',
				isFailure: true,
				isRawFailure: true,
				failureCause: 'no_credits'
			}),
			agentMessage('answered-in-words', 14, {
				body: '영업이익은 **영업으로 번 돈**입니다.',
				isFailure: true,
				isWordsOnlyAnswer: true,
				failureCause: 'usage_limit'
			}),
			agentMessage('asks-reader', 15, {
				body: '주간 회의 시간을 정해야 해요.\n\n언제가 좋을까요?\n\n1. 오전 10시\n2. 오후 3시',
				ask: {
					interactionID: 'interaction-reader',
					kind: 'choice',
					targetExternalID: 'pk-reader',
					options: timeOptions,
					resolution: this.readerResolution
				}
			}),
			...this.replies
		];
	}

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations } };
		if (capability === 'person.people.list') return { status: 200, body: { people, agentExternalID: 'pk-agent' } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: this.messages(), hasMoreBefore: false } };
		if (capability === 'person.message.send') return this.send(body);
		return super.host(capability, body);
	}

	send(body: Record<string, unknown>): { status: number; body: unknown } {
		if (this.isRefusingToSend) return { status: 503, body: { error: 'Fixture send refused' } };
		this.sent.push(body);
		const reply = { ...agentMessage('reply', 16, { body: body.body, parentID: body.parentID }), authorExternalID: 'pk-reader' };
		if (body.parentID) this.replies.push(reply);
		return { status: 200, body: reply };
	}
}

async function openChannel(page: Page, width: number): Promise<ChoiceCardFixture> {
	const fixture = new ChoiceCardFixture();
	await page.setViewportSize({ width, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger/?channel=channel-1');
	return fixture;
}

const messageOf = (page: Page, id: string) => page.locator(`[data-message-id="${id}"]`);
const cardOf = (page: Page, id: string) => messageOf(page, id).locator('[data-slot="choice-card"]');

const shownStates = ['asks-reader', 'approval-reader', 'approval-review', 'asks-park', 'resolved', 'approval-resolved', 'own-words', 'failed'];

for (const width of everyScreen) {
	test(`each choice card shows who may answer, and is gone once answered, at ${width}px`, async ({ page }, testInfo) => {
		await openChannel(page, width);

		const asksReader = messageOf(page, 'asks-reader');
		await expect(asksReader.getByText('언제가 좋을까요?')).toBeVisible();
		await expect(asksReader.getByText('1. 오전 10시')).toHaveCount(0);
		await expect(asksReader.getByRole('button', { name: /오전 10시/ })).toContainText('추천');
		await expect(asksReader.getByRole('button', { name: /오후 3시/ })).toBeEnabled();

		const approvalReader = messageOf(page, 'approval-reader');
		await expect(approvalReader.getByRole('button', { name: '승인' })).toBeEnabled();
		await expect(approvalReader.getByRole('button', { name: '거절' })).toBeEnabled();
		const quotedText = approvalReader.locator('blockquote p');
		await expect(quotedText).toHaveText('내일 회의를 10시로 옮겨요');
		expect(
			await quotedText.evaluate((paragraph) => [
				getComputedStyle(paragraph).fontStyle,
				getComputedStyle(paragraph, '::before').content,
				getComputedStyle(paragraph, '::after').content
			])
		).toEqual(['normal', 'none', 'none']);

		const asksPark = messageOf(page, 'asks-park');
		await expect(asksPark.getByRole('button')).toHaveCount(0);
		await expect(asksPark.getByText('박예시님에게 묻는 질문이에요')).toBeVisible();

		for (const id of ['resolved', 'approval-resolved', 'own-words']) {
			await expect(cardOf(page, id)).toHaveCount(0);
		}
		await expect(messageOf(page, 'resolved').getByText('어느 회의실로 잡을까요?')).toBeVisible();
		await expect(messageOf(page, 'approval-resolved').getByText('지난주 회의록을 지울까요?')).toBeVisible();

		await expect(messageOf(page, 'failed').getByText('일정을 만들지 못했어요. 캘린더 연결을 확인해 주세요.')).toBeVisible();

		for (const id of shownStates) {
			await messageOf(page, id).screenshot({ path: testInfo.outputPath(`${id}-${width}.png`) });
		}
	});
}

test('an approval keeps its exact record folded beneath the question until the reader opens it', async ({ page }, testInfo) => {
	await openChannel(page, everyScreen[0]);
	const approvalReview = messageOf(page, 'approval-review');
	const record = approvalReview.getByText('server calendar at https://calendar.example.com/mcp');

	await expect(approvalReview.getByText('캘린더 플러그인을 설치할까요?', { exact: false })).toBeVisible();
	await expect(approvalReview.getByText('<details>')).toHaveCount(0);
	await expect(record).toBeHidden();
	await expect(approvalReview.getByRole('button', { name: '승인' })).toBeEnabled();

	await approvalReview.getByText('설치 내역').click();

	await expect(record).toBeVisible();
	await approvalReview.screenshot({ path: testInfo.outputPath('approval-review-open.png') });
});

test('a long folded record wraps inside its bubble and leaves the approval buttons in place', async ({ page }) => {
	await openChannel(page, everyScreen[1]);
	const approvalPlugin = messageOf(page, 'approval-plugin');
	const record = approvalPlugin.locator('pre').filter({ hasText: 'schema gmail_send adapted' });
	const approve = approvalPlugin.getByRole('button', { name: '승인' });

	await expect(record).toBeHidden();
	const closedBubbleWidth = (await approvalPlugin.locator('[data-slot="bubble-content"]').boundingBox())?.width;

	await approvalPlugin.getByText('Google Workspace 상세 정보').click();

	await expect(record).toBeVisible();
	await expect(approve).toBeEnabled();
	expect(await record.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
	expect((await approvalPlugin.locator('[data-slot="bubble-content"]').boundingBox())?.width).toBe(closedBubbleWidth);
});

test('a failure the agent could not word shows its cause and keeps the reason folded until asked', async ({ page }) => {
	await openChannel(page, everyScreen[0]);
	const explanations = {
		'failed-transient': '일시적인 문제입니다. 잠시 후 다시 요청해 주세요.',
		'failed-administrator': '관리자가 모델 연결 설정을 확인해야 합니다.',
		'failed-usage-limit': '이번 달 사용 한도에 도달했습니다. 관리자에게 문의하세요.',
		'failed-no-credits': '회사 크레딧이 모두 소진되었습니다. 관리자에게 문의하세요.'
	};
	for (const [id, explanation] of Object.entries(explanations)) {
		await expect(messageOf(page, id).getByText('요청을 처리하지 못했습니다')).toBeVisible();
		await expect(messageOf(page, id).getByText(explanation)).toBeVisible();
	}

	const transient = messageOf(page, 'failed-transient');
	const reason = transient.getByText('model gateway returned 503', { exact: false });
	await expect(reason).toBeHidden();

	await transient.getByRole('button', { name: '기술 정보' }).click();

	await expect(reason).toBeVisible();
});

test('an answer from the words-only model reads as an ordinary message under the limit it was given under', async ({ page }) => {
	await openChannel(page, everyScreen[0]);
	const answered = messageOf(page, 'answered-in-words');

	await expect(answered.getByRole('note')).toContainText('이번 달 사용 한도에 도달해 회사 컴퓨터의 작은 모델이 답했습니다.');
	await expect(answered.getByRole('note')).not.toContainText('영업이익');
	await expect(answered.locator('strong')).toHaveText('영업으로 번 돈');
	await expect(answered.getByText('요청을 처리하지 못했습니다')).toHaveCount(0);
});

for (const width of everyScreen) {
	test(`a failure notice fills the width an agent's long message reaches, at ${width}px`, async ({ page }) => {
		await openChannel(page, width);
		const longMessageWidth = (await messageOf(page, 'approval-plugin').locator('[data-slot="bubble"]').boundingBox())?.width;

		for (const id of ['failed', 'failed-administrator']) {
			expect((await messageOf(page, id).getByRole('note').boundingBox())?.width).toBe(longMessageWidth);
		}
	});
}

test('pressing an option sends its label as the answer and the card goes away for good', async ({ page }) => {
	const fixture = await openChannel(page, everyScreen[0]);
	const asksReader = messageOf(page, 'asks-reader');

	await asksReader.getByRole('button', { name: /오후 3시/ }).click();

	await expect.poll(() => fixture.sent).toHaveLength(1);
	expect(fixture.sent[0]).toMatchObject({
		conversationID: 'channel-1',
		body: '오후 3시',
		answer: { interactionID: 'interaction-reader', key: 'afternoon' }
	});
	expect(fixture.sent[0].parentID).toBeUndefined();
	await expect(cardOf(page, 'asks-reader')).toHaveCount(0);

	fixture.readerResolution = { key: 'afternoon' };
	await page.reload();
	await expect(messageOf(page, 'asks-reader').getByText('언제가 좋을까요?')).toBeVisible();
	await expect(cardOf(page, 'asks-reader')).toHaveCount(0);
});

test('an approval is answered with the label the reader saw and the key the agent asked with', async ({ page }) => {
	const fixture = await openChannel(page, everyScreen[0]);

	await messageOf(page, 'approval-reader').getByRole('button', { name: '승인' }).click();

	await expect.poll(() => fixture.sent).toHaveLength(1);
	expect(fixture.sent[0]).toMatchObject({ body: '승인', answer: { interactionID: 'interaction-approval-reader', key: 'approve' } });
	await expect(cardOf(page, 'approval-reader')).toHaveCount(0);
});

test('a reply in words takes the options away, and a reply that was not sent gives them back', async ({ page }) => {
	const fixture = await openChannel(page, everyScreen[0]);
	fixture.isRefusingToSend = true;
	await messageOf(page, 'approval-reader').getByText('내일 회의를 10시로 옮겨요').click({ button: 'right' });
	await page.getByRole('menuitem', { name: '답글', exact: true }).click();
	const thread = page.getByRole('dialog', { name: '글타래' });
	const card = thread.locator('[data-message-id="approval-reader"] [data-slot="choice-card"]');
	const composer = thread.getByRole('combobox', { name: '답글 보내기' });
	await expect(card.getByRole('button')).toHaveCount(2);

	await composer.fill('조금 더 부드럽게 써줘');
	await composer.press('Enter');
	await expect(thread.getByRole('group', { name: '보내지 못했습니다' })).toBeVisible();
	await expect(card.getByRole('button')).toHaveCount(2);

	fixture.isRefusingToSend = false;
	await thread.getByRole('button', { name: '다시 전송' }).click();

	await expect(card).toHaveCount(0);
	await expect.poll(() => fixture.replies).toHaveLength(1);
	expect(fixture.sent[0].answer).toBeUndefined();
	await page.reload();
	await expect(messageOf(page, 'approval-reader').first()).toBeVisible();
	await expect(cardOf(page, 'approval-reader')).toHaveCount(0);
	await expect(cardOf(page, 'asks-reader')).toHaveCount(1);
});

test('an answer that was not sent says so and can be pressed again', async ({ page }) => {
	const fixture = await openChannel(page, everyScreen[0]);
	fixture.isRefusingToSend = true;

	await messageOf(page, 'asks-reader').getByRole('button', { name: /오후 3시/ }).click();

	await expect(page.getByText('보내지 못했습니다')).toBeVisible();
	await expect(cardOf(page, 'asks-reader').getByRole('button')).toHaveCount(2);
	expect(fixture.sent).toHaveLength(0);
});
