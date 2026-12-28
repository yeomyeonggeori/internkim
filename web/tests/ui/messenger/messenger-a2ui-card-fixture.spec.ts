import { expect, test, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';
import { everyScreen } from '../support/screen-widths';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const readerMemberID = '10000000-0000-4000-8000-000000000001';

const conversations = [
	{ id: 'channel-1', name: '경영지원', kind: 'group', isPrivate: false, participantExternalIDs: ['pk-reader', 'pk-park', 'pk-agent'] }
];

const people = [
	{ externalID: 'pk-reader', name: '이샘플' },
	{ externalID: 'pk-park', name: '박예시' }
];

const members = [
	{ id: readerMemberID, name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true },
	{ id: '30000000-0000-4000-8000-000000000002', name: '박예시', email: 'park@example.com', messenger: { buzz: 'pk-park' }, is_admin: false }
];

const catalogId = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';

const expenseCard = [
	{
		version: '1.0',
		createSurface: {
			surfaceId: 'main',
			catalogId,
			components: [
				{ id: 'root', component: 'Card', child: 'body' },
				{ id: 'body', component: 'Column', children: ['title', 'detail', 'note', 'actions'] },
				{ id: 'title', component: 'Text', text: '택시비 48,000원' },
				{ id: 'detail', component: 'Text', text: '박예시 · 거래처 방문', variant: 'caption' },
				{ id: 'note', component: 'TextField', label: '메모', value: { '@path': '/note' } },
				{ id: 'actions', component: 'Row', children: ['approve', 'reject'] },
				{
					id: 'approve',
					component: 'Button',
					child: 'approveLabel',
					variant: 'primary',
					action: { event: { name: 'approve_expense', context: { note: { '@path': '/note' } } } }
				},
				{ id: 'approveLabel', component: 'Text', text: '승인' },
				{
					id: 'reject',
					component: 'Button',
					child: 'rejectLabel',
					action: { event: { name: 'reject_expense', context: { note: { '@path': '/note' } } } }
				},
				{ id: 'rejectLabel', component: 'Text', text: '반려' }
			]
		}
	}
];

const leaveCard = [
	{
		version: '1.0',
		createSurface: {
			surfaceId: 'main',
			catalogId,
			components: [
				{ id: 'root', component: 'Card', child: 'body' },
				{ id: 'body', component: 'Column', children: ['title', 'kind', 'dates', 'reason', 'divider', 'actions'] },
				{ id: 'title', component: 'Text', text: '휴가 신청' },
				{
					id: 'kind',
					component: 'ChoicePicker',
					label: '종류',
					variant: 'mutuallyExclusive',
					options: [
						{ label: '연차', value: 'annual' },
						{ label: '반차', value: 'half' },
						{ label: '병가', value: 'sick' }
					],
					value: { '@path': '/kind' },
					displayStyle: 'chips'
				},
				{ id: 'dates', component: 'Row', children: ['from', 'to'] },
				{ id: 'from', component: 'DateTimeInput', value: { '@path': '/from' }, enableDate: true, label: '시작', weight: 1 },
				{ id: 'to', component: 'DateTimeInput', value: { '@path': '/to' }, enableDate: true, label: '끝', weight: 1 },
				{ id: 'reason', component: 'TextField', label: '사유', value: { '@path': '/reason' }, variant: 'longText' },
				{ id: 'divider', component: 'Divider' },
				{ id: 'actions', component: 'Row', children: ['submit'], justify: 'end' },
				{
					id: 'submit',
					component: 'Button',
					child: 'submitLabel',
					variant: 'primary',
					action: {
						event: {
							name: 'submit_leave',
							context: { kind: { '@path': '/kind' }, from: { '@path': '/from' }, to: { '@path': '/to' }, reason: { '@path': '/reason' } }
						}
					}
				},
				{ id: 'submitLabel', component: 'Text', text: '결재 올리기' }
			],
			dataModel: { kind: ['annual'] }
		}
	}
];

const unknownComponentCard = [
	{
		version: '1.0',
		createSurface: {
			surfaceId: 'main',
			catalogId,
			components: [
				{ id: 'root', component: 'Card', child: 'photo' },
				{ id: 'photo', component: 'Image', url: 'https://example.com/receipt.png' }
			]
		}
	}
];

const expenseOptions = [
	{ key: 'approve_expense', label: '승인', isRecommended: false },
	{ key: 'reject_expense', label: '반려', isRecommended: false }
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

function expenseQuestion(interactionID: string, targetExternalID: string, resolution?: { key?: string }) {
	return { interactionID, kind: 'choice', targetExternalID, options: expenseOptions, card: expenseCard, resolution };
}

class CardFixture extends WorkspaceLoadingFixture {
	readonly sent: Record<string, unknown>[] = [];

	messages() {
		return [
			agentMessage('answered', 1, {
				body: '지난주 주차비를 승인할까요?\n\n1. 승인\n2. 반려',
				ask: expenseQuestion('interaction-answered', 'pk-reader', { key: 'approve_expense' })
			}),
			agentMessage('asks-park', 2, {
				body: '박예시님, 택시비를 승인할까요?\n\n1. 승인\n2. 반려',
				ask: expenseQuestion('interaction-park', 'pk-park')
			}),
			agentMessage('unknown-component', 3, {
				body: '영수증을 확인해 주세요.\n\n1. 승인\n2. 반려',
				ask: { interactionID: 'interaction-unknown', kind: 'choice', targetExternalID: 'pk-reader', options: expenseOptions, card: unknownComponentCard }
			}),
			agentMessage('leave', 4, {
				body: '휴가 신청서를 채워 주세요.\n\n1. 결재 올리기',
				ask: {
					interactionID: 'interaction-leave',
					kind: 'choice',
					targetExternalID: 'pk-reader',
					options: [{ key: 'submit_leave', label: '결재 올리기', isRecommended: false }],
					card: leaveCard
				}
			}),
			agentMessage('expense', 5, {
				body: '이샘플님, 박예시님의 택시비를 승인할까요?\n\n1. 승인\n2. 반려',
				ask: expenseQuestion('interaction-expense', 'pk-reader')
			}),
			agentMessage('replied', 6, {
				body: '이샘플님, 식비를 승인할까요?\n\n1. 승인\n2. 반려',
				ask: expenseQuestion('interaction-replied', 'pk-reader')
			}),
			{ ...agentMessage('reply-in-words', 7, { body: '영수증부터 보여줘', parentID: 'replied' }), authorExternalID: 'pk-reader' }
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
		this.sent.push(body);
		return { status: 200, body: { ...agentMessage('reply', 8, { body: body.body }), authorExternalID: 'pk-reader' } };
	}
}

async function openChannel(page: Page, width: number): Promise<CardFixture> {
	const fixture = new CardFixture();
	await page.setViewportSize({ width, height: 1400 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/messenger/?channel=channel-1');
	return fixture;
}

const messageOf = (page: Page, id: string) => page.locator(`[data-message-id="${id}"]`);
const cardOf = (page: Page, id: string) => messageOf(page, id).locator('[data-slot="a2ui-card"]');

for (const width of everyScreen) {
	test(`a card the agent drew shows in place of its options, and only to the person asked, at ${width}px`, async ({ page }, testInfo) => {
		await openChannel(page, width);

		const expense = messageOf(page, 'expense');
		await expect(expense.getByText('이샘플님, 박예시님의 택시비를 승인할까요?')).toBeVisible();
		await expect(expense.getByText('1. 승인')).toHaveCount(0);
		await expect(cardOf(page, 'expense').getByText('택시비 48,000원')).toBeVisible();
		await expect(cardOf(page, 'expense').getByRole('button', { name: '승인' })).toBeEnabled();
		await expect(cardOf(page, 'expense').getByLabel('메모')).toBeEditable();

		await expect(cardOf(page, 'asks-park')).toHaveCount(0);
		await expect(messageOf(page, 'asks-park').getByRole('button')).toHaveCount(0);
		await expect(messageOf(page, 'asks-park').getByText('박예시님에게 묻는 질문이에요')).toBeVisible();
		await expect(messageOf(page, 'asks-park').getByRole('listitem').filter({ hasText: '반려' })).toBeVisible();
		await expect(cardOf(page, 'answered').getByRole('button', { name: '승인' })).toBeDisabled();
		await expect(cardOf(page, 'replied').getByRole('button', { name: '승인' })).toBeDisabled();

		await expect(cardOf(page, 'unknown-component')).toHaveCount(0);
		await expect(messageOf(page, 'unknown-component').locator('[data-slot="choice-card"]').getByRole('button', { name: /승인/ })).toBeEnabled();

		const leave = cardOf(page, 'leave');
		await expect(leave.getByRole('radio', { name: '연차' })).toHaveAttribute('aria-checked', 'true');
		await expect(leave.getByLabel('시작')).toHaveAttribute('type', 'date');

		for (const id of ['expense', 'leave', 'asks-park', 'answered', 'unknown-component']) {
			await messageOf(page, id).screenshot({ path: testInfo.outputPath(`${id}-${width}.png`) });
		}
	});
}

test('pressing a card button answers with its label and the values the card holds', async ({ page }) => {
	const fixture = await openChannel(page, everyScreen[0]);
	const expense = cardOf(page, 'expense');

	await expense.getByLabel('메모').fill('영수증 확인했습니다');
	await expense.getByRole('button', { name: '반려' }).click();

	await expect.poll(() => fixture.sent).toHaveLength(1);
	expect(fixture.sent[0]).toMatchObject({
		conversationID: 'channel-1',
		body: '반려',
		answer: { interactionID: 'interaction-expense', key: 'reject_expense', values: { note: '영수증 확인했습니다' } }
	});
	await expect(expense.getByRole('button', { name: '승인' })).toBeDisabled();
});

test('a form card sends what was picked, dated and written', async ({ page }) => {
	const fixture = await openChannel(page, everyScreen[0]);
	const leave = cardOf(page, 'leave');

	await leave.getByRole('radio', { name: '반차' }).click();
	await leave.getByLabel('시작').fill('2026-12-24');
	await leave.getByLabel('끝').fill('2026-12-24');
	await leave.getByLabel('사유').fill('병원 진료');
	await leave.getByRole('button', { name: '결재 올리기' }).click();

	await expect.poll(() => fixture.sent).toHaveLength(1);
	expect(fixture.sent[0]).toMatchObject({
		body: '결재 올리기',
		answer: {
			interactionID: 'interaction-leave',
			key: 'submit_leave',
			values: { kind: ['half'], from: '2026-12-24', to: '2026-12-24', reason: '병원 진료' }
		}
	});
});
