import { reasonOf } from './failure';

export type KeptAttachmentRecord = {
	digestsToConfirm: () => Promise<string[]>;
	held: (digests: string[]) => Promise<number>;
};

export type DiskQuestion = (digests: string[]) => Promise<string[]>;

export async function confirmKeptAttachments(record: KeptAttachmentRecord, heldOnDisk: DiskQuestion): Promise<number> {
	const due = await record.digestsToConfirm();
	if (due.length === 0) return 0;
	const held = await heldOnDisk(due);
	return held.length === 0 ? 0 : record.held(held);
}

type RecordAnswer = { data: unknown; error: { message: string } | null };

type RecordCaller = { rpc: (name: string, input?: Record<string, unknown>) => PromiseLike<RecordAnswer> };

function digestsIn(data: unknown): string[] {
	return Array.isArray(data) ? data.filter((digest): digest is string => typeof digest === 'string') : [];
}

export function keptAttachmentRecordOf(client: RecordCaller): KeptAttachmentRecord {
	return {
		digestsToConfirm: async () => {
			const { data, error } = await client.rpc('file_digests_to_confirm');
			if (error) throw new Error(`the record would not say which kept attachments to confirm: ${error.message}`);
			return digestsIn(data);
		},
		held: async (digests) => {
			const { data, error } = await client.rpc('file_held', { held_digests: digests });
			if (error) throw new Error(`the record would not take the confirmation of ${digests.length} attachments: ${error.message}`);
			return typeof data === 'number' ? data : 0;
		}
	};
}

export function diskQuestionOf(ask: (body: string) => Promise<Response>): DiskQuestion {
	return async (digests) => {
		const response = await ask(JSON.stringify({ digests }));
		if (!response.ok) throw new Error(`admind would not say which attachments it holds: ${response.status} ${await response.text()}`);
		const answer: unknown = await response.json();
		return typeof answer === 'object' && answer !== null && 'held' in answer ? digestsIn(answer.held) : [];
	};
}

export function confirmingKeptAttachments(record: KeptAttachmentRecord, heldOnDisk: DiskQuestion, report: (line: string) => void): () => Promise<void> {
	return async () => {
		try {
			const confirmed = await confirmKeptAttachments(record, heldOnDisk);
			if (confirmed > 0) report(`the company computer confirmed it holds ${confirmed} kept attachments due to leave storage`);
		} catch (failure) {
			report(`kept attachments were not confirmed this time, so they stay in storage: ${reasonOf(failure)}`);
		}
	};
}
