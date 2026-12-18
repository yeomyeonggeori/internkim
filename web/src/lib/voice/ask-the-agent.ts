export type Question = { kind: 'text'; text: string } | { kind: 'recording'; recording: Blob };

export type AgentMessage = { messageID: string; channelID: string; createdAt: number; text: string };

export type Answer = { channelID: string; messageID: string; text: string };

export type AgentConversation = {
	transcribe: (recording: Blob) => Promise<string>;
	send: (text: string) => Promise<AgentMessage>;
	answersSince: (question: AgentMessage) => Promise<AgentMessage[]>;
	pause: (milliseconds: number) => Promise<void>;
};

export const answerPollIntervalMilliseconds = 2000;

export const answerDeadlineMilliseconds = 10 * 60 * 1000;

export async function askTheAgent(question: Question, conversation: AgentConversation): Promise<Answer> {
	const text = await textOf(question, conversation);
	const sent = await conversation.send(text);
	return firstAnswerTo(sent, conversation);
}

async function textOf(question: Question, conversation: AgentConversation): Promise<string> {
	if (question.kind === 'text') return question.text;
	const heard = (await conversation.transcribe(question.recording)).trim();
	if (!heard) throw new Error('nothing was heard in the recording');
	return heard;
}

async function firstAnswerTo(question: AgentMessage, conversation: AgentConversation): Promise<Answer> {
	for (let waited = 0; waited < answerDeadlineMilliseconds; waited += answerPollIntervalMilliseconds) {
		const answers = await conversation.answersSince(question);
		const first = answers.toSorted((left, right) => left.createdAt - right.createdAt)[0];
		if (first) return { channelID: first.channelID, messageID: first.messageID, text: first.text };
		await conversation.pause(answerPollIntervalMilliseconds);
	}
	throw new Error('the agent did not answer within ten minutes');
}
