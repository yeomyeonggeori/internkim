import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RequestError, type StopReason } from '@agentclientprotocol/sdk';
import {
	AgentUnreachable,
	type Addressing,
	type BlueclawACPClient,
	type MessageFacts,
	type Requester,
	type PostToConversation,
	type PostedReply
} from './acp-session';
import { InboundQueue } from './inbound-queue';
import { InboundTurns } from './inbound-turn';

const root = mkdtempSync(join(tmpdir(), 'inbound-turn-'));
let taken = 0;

function directoryForOneTest(): string {
	taken += 1;
	return join(root, `turns-${taken}`);
}

afterAll(() => rmSync(root, { recursive: true, force: true }));

type AskCall = {
	requester: Requester;
	addressing: Addressing;
	message: string;
	facts: MessageFacts | undefined;
};

type AnswerTheTurn = (message: string, addressing: Addressing, facts: MessageFacts | undefined) => Promise<string>;

type Conversation = {
	posted: string[];
	postedTo: Addressing[];
	post: (addressing: Addressing, message: string) => Promise<string>;
};

function aConversation(refusal?: string): Conversation {
	const posted: string[] = [];
	const postedTo: Addressing[] = [];
	return {
		posted,
		postedTo,
		post: async (addressing, message) => {
			if (refusal) throw new Error(refusal);
			posted.push(message);
			postedTo.push(addressing);
			return `posted-${posted.length}`;
		}
	};
}

type SettleDuringTheTurn = (message: string) => Promise<boolean>;

const leavesEveryMessageToWait: SettleDuringTheTurn = async () => false;

function aClientThat(
	answer: AnswerTheTurn,
	calls: AskCall[],
	conversation: Conversation,
	settle: SettleDuringTheTurn = leavesEveryMessageToWait,
	settleCalls: string[] = []
): BlueclawACPClient {
	const client = {
		settleDuringTurn: async (_requester: Requester, _addressing: Addressing, message: string): Promise<boolean> => {
			settleCalls.push(message);
			return settle(message);
		},
		ask: async (
			requester: Requester,
			addressing: Addressing,
			message: string,
			facts?: MessageFacts
		): Promise<StopReason> => {
			calls.push({ requester, addressing, message, facts });
			const reply = await answer(message, addressing, facts);
			if (reply) await conversation.post(addressing, reply);
			return 'end_turn';
		}
	};
	return client as unknown as BlueclawACPClient;
}

function aClientThatSays(reply: string, calls: AskCall[], conversation: Conversation): BlueclawACPClient {
	return aClientThat(async () => reply, calls, conversation);
}

function aChatdBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		platform: 'buzz',
		conversationID: 'conversation-1',
		messageID: 'message-7',
		prompt: '박예시한테 DM 보내줘',
		context: {
			conversationType: 'direct',
			sender: { email: 'sample@example.com', name: '이샘플', handle: 'sample' }
		},
		...overrides
	};
}

const nothingToTell: PostToConversation = async () => '';

const firstKey = 'buzz:conversation-1:message-7';
const secondKey = 'buzz:conversation-1:message-8';
const thirdKey = 'buzz:conversation-1:message-9';

function threadOf(rootMessageID: string): string {
	return `buzz:conversation-1:${rootMessageID}`;
}

function aRootMessage(messageID: string, prompt: string): Record<string, unknown> {
	return aChatdBody({ messageID, replyTargetID: threadOf(messageID), isThread: false, prompt });
}

function aReplyInTheThreadOf(rootMessageID: string, messageID: string, prompt: string): Record<string, unknown> {
	return aChatdBody({ messageID, replyTargetID: threadOf(rootMessageID), isThread: true, prompt });
}

const addressingOfTheFirstThread: Addressing = {
	platform: 'buzz',
	conversationID: 'conversation-1',
	replyTargetID: threadOf('message-7'),
	isThread: false
};

const longestWaitMilliseconds = 3_000;

async function waitUntil(
	isReady: () => boolean | Promise<boolean>,
	waitedFor: string
): Promise<void> {
	const deadline = Date.now() + longestWaitMilliseconds;
	while (Date.now() < deadline) {
		if (await isReady()) return;
		await Bun.sleep(1);
	}
	throw new Error(`waited too long for ${waitedFor}`);
}

async function eventsStillOnDisk(directoryPath: string): Promise<string[]> {
	return (await readdir(directoryPath)).filter((name) => name.endsWith('.json'));
}

describe('InboundTurns', () => {
	test('a kept message becomes a turn and its reply goes back to the conversation', async () => {
		const directoryPath = directoryForOneTest();
		const calls: AskCall[] = [];
		const conversation = aConversation();
		const posted = conversation.posted;
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});

		expect(await turns.keep(firstKey, aChatdBody())).toBe(true);
		await turns.settled();
		await waitUntil(() => posted.length === 1, 'the reply to reach the conversation');

		expect(calls).toHaveLength(1);
		expect(calls[0].message).toBe('박예시한테 DM 보내줘');
		expect(calls[0].requester.email).toBe('sample@example.com');
		expect(posted[0]).toBe('보냈습니다');
		expect(conversation.postedTo[0].conversationID).toBe('conversation-1');
		await waitUntil(
			async () => (await eventsStillOnDisk(directoryPath)).length === 0,
			'the delivered event to leave the queue'
		);
	});

	test('the same message kept twice runs one turn and is refused the second time', async () => {
		const directoryPath = directoryForOneTest();
		const calls: AskCall[] = [];
		const conversation = aConversation();
		const posted = conversation.posted;
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});

		expect(await turns.keep(firstKey, aChatdBody())).toBe(true);
		expect(await turns.keep(firstKey, aChatdBody({ prompt: 'a later copy of the same message' }))).toBe(
			false
		);
		await turns.settled();
		await waitUntil(() => posted.length === 1, 'the reply to reach the conversation');
		await turns.settled();

		expect(calls).toHaveLength(1);
		expect(posted).toEqual(['보냈습니다']);
	});

	test('a message the relay already delivered is refused when it is replayed after the relay restarts', async () => {
		const directoryPath = directoryForOneTest();
		const calls: AskCall[] = [];
		const conversation = aConversation();
		const firstRelay = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});
		await firstRelay.keep(firstKey, aChatdBody());
		await firstRelay.settled();
		const restartedRelay = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});

		const isNew = await restartedRelay.keep(firstKey, aChatdBody());
		await restartedRelay.settled();

		expect(isNew).toBe(false);
		expect(calls).toHaveLength(1);
	});

	test('the facts of the message reach the agent alongside the words', async () => {
		const calls: AskCall[] = [];
		const conversation = aConversation();
		const posted = conversation.posted;
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aChatdBody({ replyTargetID: 'message-6', isThread: true }));
		await turns.settled();
		await waitUntil(() => posted.length === 1, 'the reply to reach the conversation');

		expect(calls[0].facts?.messageID).toBe('message-7');
		expect(calls[0].facts?.replyTargetID).toBe('message-6');
		expect(calls[0].facts?.isThread).toBe(true);
		expect(calls[0].facts?.context).toEqual({
			conversationType: 'direct',
			sender: { email: 'sample@example.com', name: '이샘플', handle: 'sample' }
		});
	});

	test('a button pressed in the messenger reaches the agent as the answer it is', async () => {
		const calls: AskCall[] = [];
		const conversation = aConversation();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			waitBeforeRetrying: async () => {}
		});
		const answeredChoice = { interactionID: 'hold-1', key: 'approve' };

		await turns.keep(firstKey, aChatdBody({ prompt: '승인', answeredChoice }));
		await turns.settled();
		await waitUntil(() => conversation.posted.length === 1, 'the reply to reach the conversation');

		expect(calls[0].facts?.answeredChoice).toEqual(answeredChoice);
	});

	test('a reply to a question a turn ended on is handed to blueclaw as a prompt of its own', async () => {
		const calls: AskCall[] = [];
		const conversation = aConversation();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(async (message) => (message === '박예시한테 DM 보내줘' ? '박예시에게 보낼까요?' : '보냈습니다'), calls, conversation),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aRootMessage('message-7', '박예시한테 DM 보내줘'));
		await turns.settled();
		await turns.keep(secondKey, aReplyInTheThreadOf('message-7', 'message-8', '응 보내줘'));
		await turns.settled();

		expect(calls.map((call) => call.message)).toEqual(['박예시한테 DM 보내줘', '응 보내줘']);
		expect(calls[1].facts).toMatchObject({ messageID: 'message-8', replyTargetID: threadOf('message-7'), isThread: true });
		expect(conversation.posted).toEqual(['박예시에게 보낼까요?', '보냈습니다']);
	});

	test('a message blueclaw leaves to wait is asked about once and becomes a prompt when the running turn ends', async () => {
		const calls: AskCall[] = [];
		const settleCalls: string[] = [];
		const running = Promise.withResolvers<string>();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(
				async (message) => (message === '오늘 일정 알려줘' ? running.promise : '네'),
				calls,
				aConversation(),
				leavesEveryMessageToWait,
				settleCalls
			),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aRootMessage('message-7', '오늘 일정 알려줘'));
		await waitUntil(() => calls.length === 1, 'the first turn to start');
		await turns.keep(secondKey, aReplyInTheThreadOf('message-7', 'message-8', '내일 일정도 알려줘'));
		await Bun.sleep(20);

		expect(calls, 'a second turn started while one was still running').toHaveLength(1);
		turns.startDraining();
		await Bun.sleep(20);

		running.resolve('일정');
		await turns.settled();

		expect(settleCalls, 'blueclaw is asked once whether the message is settled beside the turn').toEqual(['내일 일정도 알려줘']);
		expect(calls.map((call) => call.message)).toEqual(['오늘 일정 알려줘', '내일 일정도 알려줘']);
	});

	test('a session starts at once while another session of the same direct conversation still runs', async () => {
		const calls: AskCall[] = [];
		const settleCalls: string[] = [];
		const conversation = aConversation();
		const running = Promise.withResolvers<string>();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(async (message) => (message === '보고서 써줘' ? running.promise : '3시요'), calls, conversation, leavesEveryMessageToWait, settleCalls),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aRootMessage('message-7', '보고서 써줘'));
		await turns.keep(secondKey, aRootMessage('message-8', '회의 몇 시야?'));
		await waitUntil(() => conversation.posted.length === 1, 'the second session to answer first');

		expect(conversation.posted).toEqual(['3시요']);
		expect(settleCalls).toEqual([]);
		running.resolve('다 썼어요');
		await turns.settled();
		expect(conversation.posted).toEqual(['3시요', '다 썼어요']);
	});

	test('every direct message shows work from its arrival until it is done, also while it waits for another turn', async () => {
		const heard: string[] = [];
		const calls: AskCall[] = [];
		const running = Promise.withResolvers<string>();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(async (message) => (message === '오늘 일정 알려줘' ? running.promise : '네'), calls, aConversation()),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			work: {
				working: (addressing, { promptID }) => heard.push(`working ${promptID} in ${addressing.replyTargetID}`),
				said: (_addressing, { promptID, isStillWorking }) => heard.push(`${isStillWorking ? 'said' : 'ended'} ${promptID}`)
			},
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aRootMessage('message-7', '오늘 일정 알려줘'));
		await turns.keep(secondKey, aReplyInTheThreadOf('message-7', 'message-8', '고마워'));
		await waitUntil(() => heard.length === 2, 'both messages to show work');
		expect(heard).toEqual([`working message-7 in ${threadOf('message-7')}`, `working message-8 in ${threadOf('message-7')}`]);

		running.resolve('일정');
		await turns.settled();
		expect(heard.slice(2)).toEqual(['ended message-7', 'ended message-8']);
	});

	test('a message heard in a channel shows no work until the agent takes it', async () => {
		const heard: unknown[] = [];
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('', [], aConversation()),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			work: { working: (...told) => heard.push(told), said: (...told) => heard.push(told) },
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aChatdBody({ context: { conversationType: 'group', sender: { email: 'sample@example.com' } } }));
		await turns.settled();

		expect(heard).toEqual([]);
	});

	test('a stop sent while the turn runs is settled by blueclaw then and never becomes a prompt', async () => {
		const directoryPath = directoryForOneTest();
		const calls: AskCall[] = [];
		const settleCalls: string[] = [];
		const running = Promise.withResolvers<string>();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(async () => running.promise, calls, aConversation(), async (message) => message === '그만해', settleCalls),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aRootMessage('message-7', '메시지 앱 정리해줘'));
		await waitUntil(() => calls.length === 1, 'the first turn to start');
		await turns.keep(secondKey, aReplyInTheThreadOf('message-7', 'message-8', '그만해'));
		await waitUntil(async () => (await eventsStillOnDisk(directoryPath)).length === 1, 'the stop to be settled while the turn still runs');

		expect(settleCalls).toEqual(['그만해']);
		running.resolve('');
		await turns.settled();

		expect(calls.map((call) => call.message), 'a settled stop was prompted as work of its own').toEqual(['메시지 앱 정리해줘']);
		expect(await eventsStillOnDisk(directoryPath)).toHaveLength(0);
	});

	test('a stop whose settling outlasts the turn it stops is still never prompted', async () => {
		const directoryPath = directoryForOneTest();
		const calls: AskCall[] = [];
		const running = Promise.withResolvers<string>();
		const settling = Promise.withResolvers<boolean>();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(async () => running.promise, calls, aConversation(), () => settling.promise),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});

		await turns.keep(firstKey, aRootMessage('message-7', '메시지 앱 정리해줘'));
		await waitUntil(() => calls.length === 1, 'the first turn to start');
		await turns.keep(secondKey, aReplyInTheThreadOf('message-7', 'message-8', '그만해'));
		running.resolve('');
		await Bun.sleep(20);

		expect(calls, 'the stop was prompted while blueclaw was still settling it').toHaveLength(1);
		settling.resolve(true);
		await turns.settled();

		expect(calls.map((call) => call.message)).toEqual(['메시지 앱 정리해줘']);
		expect(await eventsStillOnDisk(directoryPath)).toHaveLength(0);
	});

	test('a message blueclaw could not settle during the turn waits for it rather than being lost', async () => {
		const calls: AskCall[] = [];
		const reported: string[] = [];
		const running = Promise.withResolvers<string>();
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(
				async (message) => (message === '메시지 앱 정리해줘' ? running.promise : '네'),
				calls,
				aConversation(),
				async () => {
					throw new RequestError(-32603, 'Internal error');
				}
			),
			queue: new InboundQueue({ directoryPath: directoryForOneTest() }),
			waitBeforeRetrying: async () => {},
			report: (line) => reported.push(line)
		});

		await turns.keep(firstKey, aRootMessage('message-7', '메시지 앱 정리해줘'));
		await waitUntil(() => calls.length === 1, 'the first turn to start');
		await turns.keep(secondKey, aReplyInTheThreadOf('message-7', 'message-8', '그리고 사진 앱도'));
		await waitUntil(() => reported.length === 1, 'the failure to be reported');
		running.resolve('');
		await turns.settled();

		expect(calls.map((call) => call.message)).toEqual(['메시지 앱 정리해줘', '그리고 사진 앱도']);
		expect(reported[0]).toContain('waits for the turn');
	});

	test('a turn the agent keeps refusing is retried and then dropped by name, and the person is told why', async () => {
		const directoryPath = directoryForOneTest();
		const reported: string[] = [];
		const failuresTold: PostedReply[] = [];
		let attempted = 0;
		const client = {
			ask: async (): Promise<StopReason> => {
				attempted += 1;
				throw new RequestError(-32603, 'Internal error', { error: 'a prompt with no text is nothing to answer' });
			}
		};
		const turns = new InboundTurns({
			postToConversation: async (_addressing, reply) => {
				failuresTold.push(reply);
				return 'failure-1';
			},
			client: client as unknown as BlueclawACPClient,
			queue: new InboundQueue({ directoryPath, attemptCeiling: 2 }),
			waitBeforeRetrying: async () => {},
			report: (line) => reported.push(line)
		});

		await turns.keep(firstKey, aRootMessage('message-7', '오늘 일정 알려줘'));
		await waitUntil(
			() => reported.some((line) => line.startsWith('dropped')),
			'the event to be dropped'
		);

		expect(attempted).toBe(2);
		expect(reported.filter((line) => line.includes('failed on attempt'))).toHaveLength(1);
		const dropped = reported.find((line) => line.startsWith('dropped'));
		expect(failuresTold).toEqual([{ message: expect.stringContaining('a prompt with no text is nothing to answer'), facts: expect.objectContaining({ isRawFailure: true }) }]);
		expect(dropped).toContain(firstKey);
		expect(dropped).toContain('after 2 attempts');
		expect(dropped).toContain('a prompt with no text is nothing to answer');
		expect(await eventsStillOnDisk(directoryPath)).toEqual([]);
	});

	test('a message the agent cannot be reached for outlasts the attempt ceiling and is answered once it is back', async () => {
		const directoryPath = directoryForOneTest();
		const reported: string[] = [];
		const conversation = aConversation();
		const posted = conversation.posted;
		const delays: number[] = [];
		let attempted = 0;
		const client = {
			ask: async (): Promise<StopReason> => {
				attempted += 1;
				if (attempted <= 5) throw new AgentUnreachable(new Error('connect ENOENT /run/internkim/acp/blueclaw-acp.sock'));
				await conversation.post(addressingOfTheFirstThread, '받았습니다');
				return 'end_turn';
			}
		};
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: client as unknown as BlueclawACPClient,
			queue: new InboundQueue({ directoryPath, attemptCeiling: 2 }),
			waitBeforeRetrying: async (milliseconds) => {
				delays.push(milliseconds);
			},
			report: (line) => reported.push(line)
		});

		await turns.keep(firstKey, aChatdBody());
		await waitUntil(() => posted.length > 0, 'the reply once the agent is back');
		await turns.settled();

		expect(posted).toEqual(['받았습니다']);
		expect(reported.filter((line) => line.startsWith('dropped'))).toEqual([]);
		expect(delays).toHaveLength(5);
		const expectedBases = [250, 500, 1_000, 2_000, 4_000];
		for (let index = 0; index < expectedBases.length; index += 1) {
			const base = expectedBases[index]!;
			expect(delays[index]).toBeGreaterThanOrEqual(Math.round(base * 0.75));
			expect(delays[index]).toBeLessThanOrEqual(base);
		}
		expect(await eventsStillOnDisk(directoryPath)).toEqual([]);
	});

	test('an event a stopped relay never answered is delivered once by the relay that follows it', async () => {
		const directoryPath = directoryForOneTest();
		const neverAnswered: AskCall[] = [];
		const beforeRestart = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThat(() => new Promise<string>(() => {}), neverAnswered, aConversation()),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});
		await beforeRestart.keep(firstKey, aChatdBody());
		await waitUntil(() => neverAnswered.length === 1, 'the stopped relay to start its turn');

		const calls: AskCall[] = [];
		const conversation = aConversation();
		const posted = conversation.posted;
		const afterRestart = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, conversation),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {}
		});

		afterRestart.startDraining();
		await afterRestart.settled();
		await waitUntil(() => posted.length === 1, 'the second relay to deliver the event');
		await afterRestart.settled();

		expect(calls).toHaveLength(1);
		expect(posted).toEqual(['보냈습니다']);
		expect(neverAnswered).toHaveLength(1);
		expect(await eventsStillOnDisk(directoryPath)).toEqual([]);
	});

	test('an event that is not a message the agent can answer is dropped rather than retried', async () => {
		const directoryPath = directoryForOneTest();
		const reported: string[] = [];
		const calls: AskCall[] = [];
		const turns = new InboundTurns({
			postToConversation: nothingToTell,
			client: aClientThatSays('보냈습니다', calls, aConversation()),
			queue: new InboundQueue({ directoryPath }),
			waitBeforeRetrying: async () => {},
			report: (line) => reported.push(line)
		});

		await turns.keep(firstKey, { prompt: '박예시한테 DM 보내줘', conversationID: 'conversation-1' });
		await turns.settled();

		expect(calls).toEqual([]);
		expect(reported).toHaveLength(1);
		expect(reported[0]).toContain(firstKey);
		expect(reported[0]).toContain('not a message the agent can answer');
		expect(await eventsStillOnDisk(directoryPath)).toEqual([]);
	});
});
