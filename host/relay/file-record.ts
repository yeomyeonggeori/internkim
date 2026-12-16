import type { FileRecord } from './file-copies';

type RecordAnswer = { data: unknown; error: { message: string } | null };

type RecordCaller = { rpc: (name: string, input?: Record<string, unknown>) => PromiseLike<RecordAnswer> };

type CopyRow = { path: string; size_bytes: number };

export function fileRecordOf(client: RecordCaller): FileRecord {
	return {
		keep: async (path, digest, isMessengerAttachment) => {
			const { error } = await client.rpc('file_keep', { object_path: path, object_digest: digest, is_messenger_attachment: isMessengerAttachment });
			if (error) throw new Error(`the record would not keep ${path}: ${error.message}`);
		},
		copyOf: async (digest, readerMemberID) => {
			const { data, error } = await client.rpc('file_copy_of', { object_digest: digest, reader: readerMemberID });
			if (error) throw new Error(`the record would not open the copy of ${digest}: ${error.message}`);
			const [row] = (data ?? []) as CopyRow[];
			return row ? { path: row.path, sizeBytes: row.size_bytes } : null;
		}
	};
}
