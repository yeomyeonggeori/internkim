import { describe, expect, test } from 'bun:test';
import { AskFailure, askTheAgent, type AgentConversation, type AgentMessage } from '$lib/voice/ask-the-agent';

const sent: AgentMessage = { messageID: 'question', channelID: 'dm-1', createdAt: 1000, text: '' };

function conversation(overrides: Partial<AgentConversation>): AgentConversation & { sentTexts: string[] } {
	const sentTexts: string[] = [];
	return {
		sentTexts,
		transcribe: async () => '내일 일정 알려줘',
		send: async (text) => {
			sentTexts.push(text);
			return { ...sent, text };
		},
		answersSince: async () => [],
		pause: async () => {},
		...overrides
	};
}

describe('asking the agent', () => {
	test('sends what was heard and returns the first answer after it', async () => {
		let polls = 0;
		const talk = conversation({
			answersSince: async () => {
				polls += 1;
				if (polls < 3) return [];
				return [
					{ messageID: 'later', channelID: 'dm-1', createdAt: 3000, text: '두 번째' },
					{ messageID: 'first', channelID: 'dm-1', createdAt: 2000, text: '내일은 회의가 하나 있어요.' }
				];
			}
		});
		const heard: string[] = [];
		const answer = await askTheAgent({ kind: 'recording', recording: new Blob() }, talk, (text) => heard.push(text));
		expect(heard).toEqual(['내일 일정 알려줘']);
		expect(talk.sentTexts).toEqual(['내일 일정 알려줘']);
		expect(answer).toEqual({ channelID: 'dm-1', messageID: 'first', text: '내일은 회의가 하나 있어요.' });
	});

	test('sends typed text as it was written', async () => {
		const talk = conversation({ answersSince: async () => [{ ...sent, messageID: 'a', createdAt: 2000, text: 'ok' }] });
		await askTheAgent({ kind: 'text', text: 'hello' }, talk);
		expect(talk.sentTexts).toEqual(['hello']);
	});

	test('refuses a recording nothing was heard in, sending nothing', async () => {
		const talk = conversation({ transcribe: async () => '  ' });
		await expect(askTheAgent({ kind: 'recording', recording: new Blob() }, talk)).rejects.toMatchObject({ kind: 'not_heard' });
		expect(talk.sentTexts).toEqual([]);
	});

	test('names a question it could not send', async () => {
		const offline = conversation({ send: async () => Promise.reject(new Error('the messenger is offline')) });
		const silentSpeech = conversation({ transcribe: async () => Promise.reject(new Error('speech is not ready')) });
		await expect(askTheAgent({ kind: 'text', text: 'hello' }, offline)).rejects.toMatchObject({ kind: 'not_sent' });
		await expect(askTheAgent({ kind: 'recording', recording: new Blob() }, silentSpeech)).rejects.toMatchObject({ kind: 'not_sent' });
	});

	test('gives up when no answer comes before the deadline', async () => {
		const failure = askTheAgent({ kind: 'text', text: 'hello' }, conversation({}));
		await expect(failure).rejects.toBeInstanceOf(AskFailure);
		await expect(failure).rejects.toMatchObject({ kind: 'no_answer' });
	});
});
