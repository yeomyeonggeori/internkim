import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { aCompanyPlane, type ACompanyPlane } from './a-company-plane';
import { postsTo } from './a-messenger-nobody-runs';
import { handToTheRelay, until } from './an-inbound-message';

const askedSchema = z.object({
	messages: z.array(z.object({ role: z.string(), content: z.string() })),
	tools: z.array(z.unknown()).optional(),
	response_format: z.unknown().optional()
});

const workWords = '메일 보내줘';
const translation = 'Thank you.';

let plane: ACompanyPlane;
let gateway: Bun.Server<undefined>;
let wordsModel: Bun.Server<undefined>;
const askedToWriteFor: string[] = [];

function aGatewayRefusingTheMember(): Bun.Server<undefined> {
	return Bun.serve({ port: 0, fetch: () => Response.json({ error: 'usage_limit' }, { status: 402 }) });
}

function completion(content: string): Response {
	return Response.json({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }] });
}

function aSmallModelThatOnlyWrites(): Bun.Server<undefined> {
	return Bun.serve({
		port: 0,
		fetch: async (request) => {
			const asked = askedSchema.parse(await request.json());
			if (asked.tools) return Response.json({ error: 'this model calls no tools' }, { status: 400 });
			const newest = asked.messages.at(-1)?.content ?? '';
			if (asked.response_format) {
				return completion(JSON.stringify({ wants: 'words', where: newest.includes(workWords) ? 'outside' : 'reply' }));
			}
			askedToWriteFor.push(newest);
			return completion(translation);
		}
	});
}

async function replyTo(messageID: string, message: string): Promise<Record<string, unknown>> {
	const [sender] = plane.people;
	const conversationID = `${messageID}-${plane.runIdentifier}`;
	const asked = await handToTheRelay(plane, { sender: { email: sender.email, name: sender.name }, conversationID, messageID, message });
	expect(asked.status, await asked.clone().text()).toBe(202);
	const final = () => postsTo(plane.connector, conversationID).find((post) => post.failureNotice);
	await until(`nobody was told anything. the connector saw ${JSON.stringify(plane.connector.calls)}`, () => final() !== undefined);
	return final() ?? {};
}

beforeAll(async () => {
	gateway = aGatewayRefusingTheMember();
	wordsModel = aSmallModelThatOnlyWrites();
	const refused = `http://127.0.0.1:${gateway.port}`;
	plane = await aCompanyPlane({
		messengerPlatform: 'buzz',
		inbound: 'acp',
		languageModel: {
			everyTier: { endpoint: `${refused}/api/v1`, model: 'example/large' },
			decision: { endpoint: `${refused}/api/alpha/decisions`, model: 'example/decision' },
			wordsOnly: { endpoint: `http://127.0.0.1:${wordsModel.port}/v1`, model: 'small' }
		}
	});
}, 180_000);

afterAll(async () => {
	await plane?.stop();
	gateway?.stop(true);
	wordsModel?.stop(true);
});

test('a message words can finish is answered, and says it was answered past the limit', async () => {
	const reply = await replyTo('translate', '영어로 번역해줘: 감사합니다');

	expect(reply).toMatchObject({ message: translation, isWordsOnlyAnswer: true, failureNotice: { cause: 'usage_limit' } });
}, 120_000);

test('a message that takes work gets the limit notice, and the small model writes nothing for it', async () => {
	const reply = await replyTo('mail', `박예시님한테 ${workWords}`);

	expect(reply).toMatchObject({ isRawFailure: true, failureNotice: { cause: 'usage_limit' } });
	expect(reply.isWordsOnlyAnswer).toBeUndefined();
	expect(askedToWriteFor.filter((asked) => asked.includes(workWords))).toEqual([]);
}, 120_000);
