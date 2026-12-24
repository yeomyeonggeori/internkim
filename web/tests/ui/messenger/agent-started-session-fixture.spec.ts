import { expect, test, type Page } from '@playwright/test';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';

test.use({ locale: 'ko-KR', colorScheme: 'light', contextOptions: { reducedMotion: 'reduce' } });

const conversationID = 'dm-agent';
const members = [{ id: '10000000-0000-4000-8000-000000000001', name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true }];

function messageOf(id: string, authorExternalID: string, body: string, postedAt: string, parentID?: string) {
	return { id, conversationID, parentID, authorExternalID, body, postedAt, reactions: [], attachments: [] };
}

const question = messageOf('question', 'pk-reader', '견적서 정리해줘', '2026-10-06T01:00:00.000Z');
const answer = messageOf('answer', 'pk-agent', '표로 정리했어요', '2026-10-06T01:01:00.000Z', 'question');
const briefing = messageOf('briefing', 'pk-agent', '## 오늘의 브리핑\n10시에 주간 회의가 있어요', '2026-10-05T23:00:00.000Z');

class AgentStartedSessionFixture extends WorkspaceLoadingFixture {
	readonly marks: Record<string, unknown>[] = [];
	isBriefingUnread = true;

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations: [this.conversation] } };
		if (capability === 'person.dm.ensure') return { status: 200, body: this.conversation };
		if (capability === 'person.people.list') return { status: 200, body: { people: [{ externalID: 'pk-agent', name: '김인턴' }], agentExternalID: 'pk-agent' } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: this.messagesAnswering(body), hasMoreBefore: true } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: this.isBriefingUnread ? [{ reason: 'direct', isUnread: true, message: briefing }] : [] } };
		if (capability === 'person.read_state.mark') {
			this.marks.push(body);
			return { status: 200, body: {} };
		}
		return super.host(capability, body);
	}

	private readonly conversation = { id: conversationID, name: '김인턴', kind: 'dm', isPrivate: true, isWithTheAgent: true, participantExternalIDs: ['pk-reader', 'pk-agent'] };

	private messagesAnswering(body: Record<string, unknown>) {
		if (body.threadRootsOnly) return [briefing, { ...question, lastReplyAt: answer.postedAt }];
		if (body.threadRootID === 'briefing') return [briefing];
		return [question, answer];
	}
}

async function openTheAgentTab(page: Page, fixture: AgentStartedSessionFixture): Promise<void> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.goto('/assistant');
}

test('a briefing the agent sent opens as a chat, stays in the list, and is read by being opened', async ({ page }) => {
	const fixture = new AgentStartedSessionFixture();
	await openTheAgentTab(page, fixture);

	await expect(page.getByText('10시에 주간 회의가 있어요')).toBeVisible();
	const chats = page.getByRole('complementary', { name: '대화' }).getByRole('listitem');
	await expect(chats).toHaveText([/견적서 정리해줘/, /오늘의 브리핑/]);
	await expect.poll(() => fixture.marks).toContainEqual({ conversationID, messageID: 'briefing' });

	await chats.filter({ hasText: '견적서 정리해줘' }).getByRole('button').click();
	await expect(page.getByText('표로 정리했어요')).toBeVisible();
	await expect(page.getByText('10시에 주간 회의가 있어요')).toBeHidden();
});

test('a new chat records nothing as read', async ({ page }) => {
	const fixture = new AgentStartedSessionFixture();
	fixture.isBriefingUnread = false;
	await openTheAgentTab(page, fixture);

	await expect(page.getByRole('complementary', { name: '대화' }).getByRole('listitem')).toHaveCount(2);
	await expect(page.getByText('10시에 주간 회의가 있어요')).toBeHidden();
	expect(fixture.marks).toEqual([]);
});
