export const messageArrivedEventKind = 'message.arrived';
export const messageChangedEventKind = 'message.changed';
export const channelChangedEventKind = 'channel.changed';
export const recordChangedEventKind = 'record.changed';
export const recordChangedHeader = 'Record-Changed';
export const recordSubjects = ['task', 'attendance', 'organization'] as const;

export type RecordSubject = (typeof recordSubjects)[number];

export function recordSubjectsIn(said: string | null | undefined): RecordSubject[] {
	const named = new Set((said ?? '').split(',').map((subject) => subject.trim()));
	return recordSubjects.filter((subject) => named.has(subject));
}

export const resumeAfterParameter = 'after';

export type CompanyEvent = {
	kind: string;
	conversationID?: string;
	threadRootID?: string;
	messageID?: string;
	authorExternalID?: string;
	work?: unknown;
	message?: unknown;
	subjects?: RecordSubject[];
};

export function companyEventOf(offered: unknown): CompanyEvent | null {
	if (typeof offered !== 'object' || offered === null) return null;
	const { kind, conversationID, threadRootID, messageID, authorExternalID, work, message, subjects } = offered as Record<string, unknown>;
	if (typeof kind !== 'string' || kind === '') return null;
	return {
		kind,
		...(typeof conversationID === 'string' ? { conversationID } : {}),
		...(typeof threadRootID === 'string' ? { threadRootID } : {}),
		...(typeof messageID === 'string' ? { messageID } : {}),
		...(typeof authorExternalID === 'string' ? { authorExternalID } : {}),
		...(work !== undefined ? { work } : {}),
		...(message !== undefined ? { message } : {}),
		...(Array.isArray(subjects) ? { subjects: recordSubjectsIn(subjects.join(',')) } : {})
	};
}
