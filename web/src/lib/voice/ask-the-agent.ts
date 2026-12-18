export type Question = { kind: 'text'; text: string } | { kind: 'recording'; recording: Blob };

export type AgentMessage = { messageID: string; channelID: string; createdAt: number; text: string };

export type Answer = { channelID: string; messageID: string; text: string };

export type AgentConversation = {
	transcribe: (recording: Blob) => Promise<string>;
	send: (text: string) => Promise<AgentMessage>;
	answersSince: (question: AgentMessage) => Promise<AgentMessage[]>;
	pause: (milliseconds: number) => Promise<void>;
};

export type AskFailureKind = 'not_heard' | 'not_sent' | 'no_answer';

export class AskFailure extends Error {
	constructor(
		readonly kind: AskFailureKind,
		message: string,
		options?: { cause?: unknown }
	) {
		super(message, options);
	}
}

export const answerPollIntervalMilliseconds = 2000;

export const answerDeadlineMilliseconds = 10 * 60 * 1000;

export async function askTheAgent(
	question: Question,
	conversation: AgentConversation,
	heard: (text: string) => void = () => {}
): Promise<Answer> {
	const text = await textOf(question, conversation);
	heard(text);
	const sent = await failingAs('not_sent', 'the question was not sent', () => conversation.send(text));
	return firstAnswerTo(sent, conversation);
}

async function textOf(question: Question, conversation: AgentConversation): Promise<string> {
	if (question.kind === 'text') return question.text;
	const transcript = await failingAs('not_sent', 'the recording was not transcribed', () =>
		conversation.transcribe(question.recording)
	);
	const heard = transcript.trim();
	if (!heard) throw new AskFailure('not_heard', 'nothing was heard in the recording');
	return heard;
}

async function failingAs<Value>(kind: AskFailureKind, message: string, attempt: () => Promise<Value>): Promise<Value> {
	try {
		return await attempt();
	} catch (cause) {
		throw new AskFailure(kind, message, { cause });
	}
}

async function firstAnswerTo(question: AgentMessage, conversation: AgentConversation): Promise<Answer> {
	for (let waited = 0; waited < answerDeadlineMilliseconds; waited += answerPollIntervalMilliseconds) {
		const answers = await failingAs('no_answer', 'the answer could not be read', () => conversation.answersSince(question));
		const first = answers.toSorted((left, right) => left.createdAt - right.createdAt)[0];
		if (first) return { channelID: first.channelID, messageID: first.messageID, text: first.text };
		await conversation.pause(answerPollIntervalMilliseconds);
	}
	throw new AskFailure('no_answer', 'the agent did not answer within ten minutes');
}
