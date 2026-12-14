import type { FileRecord, KeptCopy } from './file-copies';

export type RecordInMemory = FileRecord & { kept: Map<string, KeptCopy>; opened: { digest: string; readerMemberID?: string }[] };

export function fileRecordInMemory(sizeOf: (path: string) => number): RecordInMemory {
	const kept = new Map<string, KeptCopy>();
	const opened: RecordInMemory['opened'] = [];
	return {
		kept,
		opened,
		keep: async (path, digest, readerMemberID) => {
			kept.set(digest, { path, sizeBytes: sizeOf(path) });
			if (readerMemberID) opened.push({ digest, readerMemberID });
		},
		copyOf: async (digest, readerMemberID) => {
			const copy = kept.get(digest);
			if (copy) opened.push({ digest, readerMemberID });
			return copy ?? null;
		}
	};
}
