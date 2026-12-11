import { describe, expect, test } from 'bun:test';
import { answerMessengerRequest } from './messenger';
import { serverOfflineAnswer, oneShotAnswerOf } from './routing';

describe('a media read while no company computer answers', () => {
	test('is answered offline from the head, without asking again for a stream or a read', async () => {
		const asked: string[] = [];
		const response = await answerMessengerRequest(new Request(`https://acme.example.test/media/${'a'.repeat(64)}.png`), 'acme.example.test', {
			headMedia: async () => {
				asked.push('head');
				return oneShotAnswerOf(serverOfflineAnswer('r1'));
			},
			streamMedia: async () => {
				asked.push('stream');
				return null;
			},
			call: async (capability) => {
				asked.push(capability);
				return oneShotAnswerOf(serverOfflineAnswer('r2'));
			}
		});

		expect(asked).toEqual(['head']);
		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({ error: 'server_offline' });
	});
});
