import type { FileRecord, KeptCopy } from './file-copies';

export type RecordInMemory = FileRecord & { kept: Map<string, KeptCopy>; lookedFor: { digest: string; readerMemberID?: string }[] };

export function fileRecordInMemory(sizeOf: (path: string) => number): RecordInMemory {
	const kept = new Map<string, KeptCopy>();
	const lookedFor: RecordInMemory['lookedFor'] = [];
	return {
		kept,
		lookedFor,
		keep: async (path, digest) => void kept.set(digest, { path, sizeBytes: sizeOf(path) }),
		copyOf: async (digest, readerMemberID) => {
			const copy = kept.get(digest);
			if (copy) lookedFor.push({ digest, readerMemberID });
			return copy ?? null;
		}
	};
}
