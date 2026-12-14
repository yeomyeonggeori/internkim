import { describe, expect, test } from 'bun:test';
import { answerMessengerRequest } from './messenger';
import { oneShotAnswerOf, serverOfflineAnswer, type OneShotAnswer } from './routing';

describe('a media read', () => {
	async function readWith(answer: OneShotAnswer): Promise<{ response: Response; asked: string[] }> {
		const asked: string[] = [];
		const request = new Request(`https://acme.example.test/media/${'a'.repeat(64)}.png`);
		const response = await answerMessengerRequest(request, 'acme.example.test', async (capability) => {
			asked.push(capability);
			return answer;
		});
		return { response, asked };
	}

	test('while no company computer answers is answered offline, asking once', async () => {
		const { response, asked } = await readWith(oneShotAnswerOf(serverOfflineAnswer('r1')));

		expect(asked).toEqual(['messenger.media.head']);
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ error: 'server_offline' });
	});

	test('the computer allows without naming a copy is never an empty picture', async () => {
		const { response } = await readWith({ requestID: 'r1', status: 200, body: { headers: { 'content-type': 'image/png' }, bodyBase64: '' } });

		expect(response.status).toBe(503);
	});
});
