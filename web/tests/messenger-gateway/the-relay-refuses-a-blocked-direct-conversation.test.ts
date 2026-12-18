import { SQL } from 'bun';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { getToken } from 'nostr-tools/nip98';
import { finalizeEvent, generateSecretKey, getPublicKey, type EventTemplate } from 'nostr-tools/pure';
import { BuzzAdapter } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/adapter';
import { RelayRejectedEvent } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-connection';
import { closeEveryPooledRelay, withRelayAs } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/relay-pool';
import { channelIDFromAcknowledgement } from '../../../.dependency/blueclaw/chatd/src/adapters/buzz/user-session';
import { createBuzzPersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/buzz';
import type { ActorCredential, PersonalGateway } from '../../../.dependency/blueclaw/chatd/src/personal/gateway';
import { LocalProcesses, startPinnedMessengerRelay, type PinnedMessengerRelay } from '../support/pinned-messenger-relay';

const startupMilliseconds = 120_000;
const conversationMilliseconds = 60_000;
const name = `member-block-${Date.now()}`;
const publicHost = `${name}.example.test`;
const relayURL = `wss://${publicHost}`;
const processes = new LocalProcesses();
const messageKind = 9;
const editKind = 40003;
const reactionKind = 7;
const leaveKind = 9022;
const messageDeletionKind = 9005;
const eventDeletionKind = 5;
const directOpenKind = 41010;
const directAddMemberKind = 41011;
const messageDiffKind = 40008;

type Person = ActorCredential & { externalID: string; secretKey: Uint8Array; displayName: string };
type Conversation = { id: string; messageOf: Map<string, string> };
type Answers = { message: string; edit: string; reaction: string; messageOverHTTP: string };

let relay: PinnedMessengerRelay | null = null;
let relayDatabase: SQL | null = null;
let messenger: PersonalGateway;

function aPerson(displayName: string): Person {
	const secretKey = generateSecretKey();
	return { kind: 'buzz-secret', secret: Buffer.from(secretKey).toString('hex'), externalID: getPublicKey(secretKey), secretKey, displayName };
}

function threePeople(): [Person, Person, Person] {
	return [aPerson('이샘플'), aPerson('박예시'), aPerson('최견본')];
}

function relayPort(): number {
	if (!relay) throw new Error('the relay has not started');
	return relay.port;
}

function database(): SQL {
	if (!relayDatabase) throw new Error('the relay database is not open');
	return relayDatabase;
}

function verdictOf(answer: string): string {
	return answer.startsWith('blocked:') ? 'blocked' : answer;
}

async function answerOverSocket(person: Person, kind: number, content: string, tags: string[][]): Promise<string> {
	try {
		await withRelayAs(relayURL, person.secret, undefined, (connection) => connection.publish(kind, content, tags));
		return 'accepted';
	} catch (error) {
		if (error instanceof RelayRejectedEvent) return verdictOf(error.answer);
		throw error;
	}
}

async function answerOverHTTP(person: Person, kind: number, content: string, tags: string[][]): Promise<string> {
	const event = finalizeEvent({ kind, content, tags, created_at: Math.floor(Date.now() / 1000) }, person.secretKey);
	const signedWithNonce = (template: EventTemplate) =>
		finalizeEvent({ ...template, tags: [...template.tags, ['nonce', crypto.randomUUID()]] }, person.secretKey);
	const authorization = await getToken(`https://${publicHost}/events`, 'POST', signedWithNonce, true, event);
	const response = await fetch(`http://127.0.0.1:${relayPort()}/events`, {
		method: 'POST',
		headers: { Host: publicHost, Authorization: authorization, 'Content-Type': 'application/json' },
		body: JSON.stringify(event)
	});
	const answer: unknown = await response.json();
	if (response.ok && fieldOf(answer, 'accepted') === true) return 'accepted';
	return verdictOf(String(fieldOf(answer, 'error') ?? fieldOf(answer, 'message') ?? response.status));
}

function fieldOf(value: unknown, field: string): unknown {
	return typeof value === 'object' && value !== null ? Reflect.get(value, field) : undefined;
}

async function aDirectConversation(first: Person, second: Person): Promise<Conversation> {
	const direct = await messenger.ensureDirectConversation(first, [second.externalID]);
	return withAMessageFromEach(direct.id, [first, second]);
}

async function aDirectConversationOfThree(opener: Person, others: Person[]): Promise<Conversation> {
	const acknowledgement = await withRelayAs(relayURL, opener.secret, undefined, (connection) =>
		connection.publishForAcknowledgement(directOpenKind, '', others.map((person) => ['p', person.externalID]))
	);
	const id = channelIDFromAcknowledgement(acknowledgement);
	if (!id) throw new Error(`the relay opened no direct conversation: ${acknowledgement}`);
	return withAMessageFromEach(id, [opener, ...others]);
}

async function aGroupChannel(owner: Person, others: Person[]): Promise<Conversation> {
	const channel = await messenger.createChannel(owner, {
		name: `${name}-${crypto.randomUUID().slice(0, 8)}`,
		visibility: 'private',
		memberExternalIDs: others.map((person) => person.externalID)
	});
	return withAMessageFromEach(channel.id, [owner, ...others]);
}

async function withAMessageFromEach(id: string, people: Person[]): Promise<Conversation> {
	const messageOf = new Map<string, string>();
	for (const person of people) {
		messageOf.set(person.externalID, (await messenger.sendMessage(person, id, `${person.displayName}의 첫 메시지`)).id);
	}
	return { id, messageOf };
}

function messageOf(conversation: Conversation, person: Person): string {
	const id = conversation.messageOf.get(person.externalID);
	if (!id) throw new Error(`${person.displayName} wrote nothing in ${conversation.id}`);
	return id;
}

async function answersTo(person: Person, other: Person, conversation: Conversation): Promise<Answers> {
	const inConversation = ['h', conversation.id];
	return {
		message: await answerOverSocket(person, messageKind, `${person.displayName}의 메시지`, [inConversation]),
		edit: await answerOverSocket(person, editKind, `${person.displayName}의 고친 메시지`, [inConversation, ['e', messageOf(conversation, person)]]),
		reaction: await answerOverSocket(person, reactionKind, '+', [['e', messageOf(conversation, other)], inConversation]),
		messageOverHTTP: await answerOverHTTP(person, messageKind, `${person.displayName}의 HTTP 메시지`, [inConversation])
	};
}

function every(verdict: string): Answers {
	return { message: verdict, edit: verdict, reaction: verdict, messageOverHTTP: verdict };
}

async function currentMembersOf(conversationID: string): Promise<number> {
	const [row] = await database()`select count(*)::int as members from channel_members where channel_id = ${conversationID}::uuid and removed_at is null`;
	return Number(fieldOf(row, 'members'));
}

async function blocked(first: Person, second: Person): Promise<void> {
	await database().unsafe('create schema if not exists internkim');
	await database().unsafe(
		'create table if not exists internkim.member_block_pair (first_pubkey bytea not null, second_pubkey bytea not null, primary key (first_pubkey, second_pubkey))'
	);
	await database()`insert into internkim.member_block_pair (first_pubkey, second_pubkey) values (decode(${first.externalID}, 'hex'), decode(${second.externalID}, 'hex'))`;
}

beforeAll(async () => {
	relay = await startPinnedMessengerRelay(processes, name, publicHost);
	relayDatabase = new SQL(relay.databaseURL);
	process.env.CHATD_BUZZ_RELAY_URL = relayURL;
	process.env.CHATD_BUZZ_RELAY_DIAL_URL = `ws://127.0.0.1:${relay.port}`;
	const agent = new BuzzAdapter({ relayURL, privateKeyHex: aPerson('Agent').secret, botDisplayName: 'Agent' });
	messenger = createBuzzPersonalGateway(agent, { relayURL });
}, startupMilliseconds);

afterAll(async () => {
	closeEveryPooledRelay();
	delete process.env.CHATD_BUZZ_RELAY_URL;
	delete process.env.CHATD_BUZZ_RELAY_DIAL_URL;
	await relayDatabase?.close();
	await processes.stop();
	await relay?.removeWhatItKept();
}, startupMilliseconds);

describe('the relay refuses a direct conversation between two people who blocked each other', () => {
	test('a relay whose host keeps no block table lets every write through', async () => {
		const [sample, example] = threePeople();
		const direct = await aDirectConversation(sample, example);

		expect(await answersTo(sample, example, direct)).toEqual(every('accepted'));
		expect(await answersTo(example, sample, direct)).toEqual(every('accepted'));
	}, conversationMilliseconds);

	test('a message, an edit and a reaction from either of the two are refused, over the socket and over HTTP', async () => {
		const [sample, example] = threePeople();
		const direct = await aDirectConversation(sample, example);

		await blocked(sample, example);

		expect(await answersTo(sample, example, direct)).toEqual(every('blocked'));
		expect(await answersTo(example, sample, direct)).toEqual(every('blocked'));
	}, conversationMilliseconds);

	test('two people who did not block each other write as before', async () => {
		const [sample, example, specimen] = threePeople();
		const direct = await aDirectConversation(sample, specimen);

		await blocked(sample, example);

		expect(await answersTo(sample, specimen, direct)).toEqual(every('accepted'));
		expect(await answersTo(specimen, sample, direct)).toEqual(every('accepted'));
	}, conversationMilliseconds);

	test('any other content, a message diff among it, is refused too', async () => {
		const [sample, example] = threePeople();
		const direct = await aDirectConversation(sample, example);

		await blocked(sample, example);

		expect(await answerOverSocket(sample, messageDiffKind, '이샘플의 차이', [['h', direct.id], ['e', messageOf(direct, sample)]])).toBe('blocked');
	}, conversationMilliseconds);

	test('the conversation does not grow in place, and a separate conversation of all three still opens', async () => {
		const [sample, example, specimen] = threePeople();
		const direct = await aDirectConversation(sample, example);

		await blocked(sample, example);
		const inPlace = await answerOverSocket(sample, directAddMemberKind, '', [['h', direct.id], ['p', specimen.externalID], ['history', 'include']]);
		const separately = await answerOverSocket(sample, directAddMemberKind, '', [['h', direct.id], ['p', specimen.externalID]]);

		expect({ inPlace, separately, membersLeft: await currentMembersOf(direct.id) }).toEqual({ inPlace: 'blocked', separately: 'accepted', membersLeft: 2 });
	}, conversationMilliseconds);

	test('either of the two still deletes their own message and takes back their own reaction', async () => {
		const [sample, example] = threePeople();
		const direct = await aDirectConversation(sample, example);
		const reaction = await withRelayAs(relayURL, example.secret, undefined, (connection) =>
			connection.publish(reactionKind, '+', [['e', messageOf(direct, sample)], ['h', direct.id]])
		);

		await blocked(sample, example);

		expect({
			messageDeletion: await answerOverSocket(sample, messageDeletionKind, '', [['h', direct.id], ['e', messageOf(direct, sample)]]),
			reactionRemoval: await answerOverSocket(example, eventDeletionKind, '', [['h', direct.id], ['e', reaction.id], ['k', String(reactionKind)]])
		}).toEqual({ messageDeletion: 'accepted', reactionRemoval: 'accepted' });
	}, conversationMilliseconds);

	test('a blocked person still leaves the conversation', async () => {
		const [sample, example] = threePeople();
		const direct = await aDirectConversation(sample, example);

		await blocked(example, sample);

		expect(await answerOverSocket(example, leaveKind, '', [['h', direct.id]])).toBe('accepted');
	}, conversationMilliseconds);

	test('a direct conversation of three people holding a blocked pair is unaffected', async () => {
		const [sample, example, specimen] = threePeople();
		const conversation = await aDirectConversationOfThree(sample, [example, specimen]);
		const [channel] = await database()`select channel_type from channels where id = ${conversation.id}::uuid`;
		expect(fieldOf(channel, 'channel_type')).toBe('dm');

		await blocked(sample, example);

		expect(await answersTo(sample, example, conversation)).toEqual(every('accepted'));
		expect(await answersTo(example, sample, conversation)).toEqual(every('accepted'));
	}, conversationMilliseconds);

	test('a group channel the two share is not a direct conversation', async () => {
		const [sample, example, specimen] = threePeople();
		const group = await aGroupChannel(specimen, [sample, example]);

		await blocked(sample, example);

		expect(await answersTo(sample, example, group)).toEqual(every('accepted'));
		expect(await answersTo(example, sample, group)).toEqual(every('accepted'));
	}, conversationMilliseconds);
});
