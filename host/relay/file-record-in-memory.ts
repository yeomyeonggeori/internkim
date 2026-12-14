import type { FileRecord, KeptCopy } from './file-copies';

export type RecordInMemory = FileRecord & { kept: Map<string, KeptCopy>; lookedFor: string[] };

export function fileRecordInMemory(sizeOf: (path: string) => number): RecordInMemory {
	const kept = new Map<string, KeptCopy>();
	const lookedFor: string[] = [];
	return {
		kept,
		lookedFor,
		keep: async (path, digest) => void kept.set(digest, { path, sizeBytes: sizeOf(path) }),
		copyOf: async (digest) => {
			lookedFor.push(digest);
			return kept.get(digest) ?? null;
		}
	};
}
