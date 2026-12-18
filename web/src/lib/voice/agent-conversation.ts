import { invokeTool } from '$lib/public-api-call';
import type { AgentConversation, AgentMessage } from './ask-the-agent';
import { transcribed } from './speech';

type MessageCandidate = {
	messageID: string;
	channelID: string;
	rootMessageID?: string;
	createdAt: number;
	text?: string;
	preview?: string;
};

type MessageSearchResult = { candidates: MessageCandidate[] };

type MessageSendResult = { messageIDs: string[] };

const answersRead = 5;

export const agentConversation: AgentConversation = {
	transcribe: transcribed,
	send: async (text) => {
		const sent = await invokeTool<MessageSendResult>('message_send', { targetType: 'directMessage', message: text });
		const [message] = await messagesNamed(sent.messageIDs);
		if (!message) throw new Error('the message was sent and could not be read back');
		return message;
	},
	answersSince: async (question) => {
		const recent = await invokeTool<MessageSearchResult>('message_search', {
			scope: 'directMessage',
			authoredBy: 'assistant',
			limit: answersRead
		});
		const answers = recent.candidates.filter((candidate) => !candidate.rootMessageID && candidate.createdAt > question.createdAt);
		return answers.length === 0 ? [] : messagesNamed(answers.map((answer) => answer.messageID));
	},
	pause: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
};

async function messagesNamed(messageIDs: string[]): Promise<AgentMessage[]> {
	const read = await invokeTool<MessageSearchResult>('message_search', { messageIDs });
	return read.candidates.map((candidate) => ({
		messageID: candidate.messageID,
		channelID: candidate.channelID,
		createdAt: candidate.createdAt,
		text: candidate.text ?? candidate.preview ?? ''
	}));
}
