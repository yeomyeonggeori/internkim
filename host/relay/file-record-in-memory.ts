import type { FileRecord, KeptCopy } from './file-copies';

export type RecordInMemory = FileRecord & {
	kept: Map<string, KeptCopy>;
	keptAttachments: Set<string>;
	lookedFor: { digest: string; readerMemberID?: string }[];
};

export function fileRecordInMemory(sizeOf: (path: string) => number): RecordInMemory {
	const kept = new Map<string, KeptCopy>();
	const keptAttachments = new Set<string>();
	const lookedFor: RecordInMemory['lookedFor'] = [];
	return {
		kept,
		keptAttachments,
		lookedFor,
		keep: async (path, digest, isMessengerAttachment) => {
			kept.set(digest, { path, sizeBytes: sizeOf(path) });
			if (isMessengerAttachment) keptAttachments.add(digest);
		},
		copyOf: async (digest, readerMemberID) => {
			const copy = kept.get(digest);
			if (copy) lookedFor.push({ digest, readerMemberID });
			return copy ?? null;
		}
	};
}
