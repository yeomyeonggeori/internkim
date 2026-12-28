import type { ChannelChoiceOption, ChannelInteraction, ChannelMessage } from './channel-api';

export type ChoiceCardOption = ChannelChoiceOption & { position: number; isDeclining: boolean };

export type ChoiceCard = {
	layout: 'list' | 'pair';
	options: ChoiceCardOption[];
};

export type ChoiceFooter =
	| { kind: 'choosing'; card: ChoiceCard }
	| { kind: 'askedOf'; askedName: string };

export type ApprovalOptionLabels = { approve: string; reject: string };

export type PressedChoice = { key: string; pressedAt: number };

export const pressedChoiceLifetimeMilliseconds = 120_000;

export function choiceFooterOf(
	interaction: ChannelInteraction,
	readerID: string,
	isAnswered: boolean,
	approvalLabels: ApprovalOptionLabels
): ChoiceFooter | undefined {
	if (interaction.resolution || isAnswered || interaction.targetID === '') return undefined;
	if (!isAskingReader(interaction, readerID)) return { kind: 'askedOf', askedName: interaction.targetName };
	const options = drawnOptions(interaction, approvalLabels);
	const layout = interaction.kind === 'approval' && options.length === 2 ? 'pair' : 'list';
	return { kind: 'choosing', card: { layout, options } };
}

function drawnOptions(interaction: ChannelInteraction, approvalLabels: ApprovalOptionLabels): ChoiceCardOption[] {
	return labelledOptions(interaction, approvalLabels).map((option, index) => ({
		...option,
		position: index + 1,
		isDeclining: option.key === 'reject'
	}));
}

function labelledOptions(interaction: ChannelInteraction, approvalLabels: ApprovalOptionLabels): ChannelChoiceOption[] {
	return interaction.options
		.map((option) => ({ ...option, label: option.label || approvalLabelOf(option.key, approvalLabels) }))
		.filter((option) => option.label !== '');
}

function approvalLabelOf(key: string, approvalLabels: ApprovalOptionLabels): string {
	if (key === 'approve') return approvalLabels.approve;
	if (key === 'reject') return approvalLabels.reject;
	return '';
}

export function isAskingReader(interaction: ChannelInteraction, readerID: string): boolean {
	return interaction.targetID !== '' && interaction.targetID === readerID;
}

export function hasReplyFromWhomItAsks(question: ChannelMessage, messages: readonly ChannelMessage[], isGroup: boolean): boolean {
	const askedID = question.interaction?.targetID;
	if (!askedID) return false;
	return messages.some(
		(message) =>
			message.sender.id === askedID &&
			Date.parse(message.sentAt) > Date.parse(question.sentAt) &&
			isWhereAnAnswerGoes(message, question, isGroup)
	);
}

function isWhereAnAnswerGoes(message: ChannelMessage, question: ChannelMessage, isGroup: boolean): boolean {
	if (question.threadRootId) return message.threadRootId === question.threadRootId;
	if (message.threadRootId) return message.threadRootId === question.id;
	return !isGroup;
}

export function pressedChoicesStillAwaited(
	pressed: ReadonlyMap<string, PressedChoice>,
	now: number
): ReadonlyMap<string, PressedChoice> {
	const awaited = [...pressed].filter(([, choice]) => now - choice.pressedAt < pressedChoiceLifetimeMilliseconds);
	return awaited.length === pressed.size ? pressed : new Map(awaited);
}

export function textWithoutOptionLines(text: string, options: readonly Pick<ChannelChoiceOption, 'label'>[]): string {
	const labelled = options.filter((option) => option.label !== '');
	if (labelled.length === 0) return text;
	const lines = text.split('\n');
	const firstOptionLine = lines.length - labelled.length;
	if (firstOptionLine < 0) return text;
	const isEveryOptionLine = labelled.every(
		(option, index) => lines[firstOptionLine + index] === `${index + 1}. ${option.label}`
	);
	if (!isEveryOptionLine) return text;
	const linesBefore = lines.slice(0, firstOptionLine);
	if (linesBefore.at(-1) === '') linesBefore.pop();
	return linesBefore.join('\n');
}
