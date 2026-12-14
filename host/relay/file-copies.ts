import { newFilePath, objectAddress } from '../../web/src/lib/file-store/address';
import { TransferFailed, type StoreAccess, type TransferProgress } from '../../web/src/lib/file-store/store';
import { reasonOf } from './failure';
import { copyIntoStore, moveWithinStore, type RangedSource } from './transfer-store';

export type KeptCopy = { path: string; sizeBytes: number };

export type FileRecord = {
	keep: (path: string, digest: string, readerMemberID?: string) => Promise<void>;
	copyOf: (digest: string, readerMemberID?: string) => Promise<KeptCopy | null>;
};

export type FileCopySettings = {
	companyID: string;
	access: StoreAccess;
	record: FileRecord;
	report: (line: string) => void;
};

export type FileOriginal = { digest: string; contentType: string; source: RangedSource };

export type ReadableCopy = { address: string; sizeBytes: number };

type Filling = { copied: Promise<KeptCopy>; listeners: Set<TransferProgress>; readerMemberID?: string };

export class FileCopies {
	private readonly fillings = new Map<string, Filling>();

	constructor(private readonly settings: FileCopySettings) {}

	async openedFor(memberID: string, original: FileOriginal, onProgress: TransferProgress): Promise<ReadableCopy> {
		const readable = await this.readableBy(memberID, original.digest);
		if (readable) return readable;
		const filling = this.fillingOf(original, memberID);
		filling.listeners.add(onProgress);
		const copy = await filling.copied;
		if (filling.readerMemberID === memberID) return this.addressed(copy);
		const shared = await this.readableBy(memberID, original.digest);
		if (!shared) throw new TransferFailed(502, `the copy of ${original.digest} was made and is not there`);
		return shared;
	}

	async readableBy(memberID: string, digest: string): Promise<ReadableCopy | null> {
		const kept = await this.settings.record.copyOf(digest, memberID);
		return kept && this.addressed(kept);
	}

	private addressed({ path, sizeBytes }: KeptCopy): ReadableCopy {
		return { address: objectAddress(this.settings.access.projectURL, path), sizeBytes };
	}

	keptCopyOf(digest: string): Promise<KeptCopy | null> {
		return this.settings.record.copyOf(digest);
	}

	filled(original: FileOriginal): Promise<KeptCopy> {
		return this.fillingOf(original).copied;
	}

	private fillingOf(original: FileOriginal, readerMemberID?: string): Filling {
		return this.fillings.get(original.digest) ?? this.startFilling(original, readerMemberID);
	}

	async keepStored(storedPath: string, digest: string): Promise<void> {
		const { access, companyID, record, report } = this.settings;
		const isWhereFilesSit = storedPath.startsWith(`${companyID}/file/`);
		const path = isWhereFilesSit ? storedPath : newFilePath(companyID);
		try {
			if (!isWhereFilesSit) await moveWithinStore(access, storedPath, path);
			await record.keep(path, digest);
		} catch (failure) {
			report(`the upload at ${storedPath} did not become the copy of ${digest}: ${reasonOf(failure)}`);
		}
	}

	private startFilling(original: FileOriginal, readerMemberID?: string): Filling {
		const listeners = new Set<TransferProgress>();
		const tellEachListener: TransferProgress = (copiedBytes, totalBytes) => {
			for (const listener of listeners) listener(copiedBytes, totalBytes);
		};
		const copied = this.copiedIntoTheStore(original, tellEachListener, readerMemberID).finally(() => this.fillings.delete(original.digest));
		const filling = { copied, listeners, readerMemberID };
		this.fillings.set(original.digest, filling);
		return filling;
	}

	private async copiedIntoTheStore(original: FileOriginal, onProgress: TransferProgress, readerMemberID?: string): Promise<KeptCopy> {
		const { access, companyID, record, report } = this.settings;
		const path = newFilePath(companyID);
		try {
			const { sizeBytes } = await copyIntoStore(access, path, original.contentType, original.source, { onProgress, expectedDigest: original.digest });
			await record.keep(path, original.digest, readerMemberID);
			return { path, sizeBytes };
		} catch (failure) {
			report(`copy ${original.digest} not filled: ${reasonOf(failure)}`);
			throw failure;
		}
	}
}

export function digestInURL(url: string): string {
	if (!URL.canParse(url)) return '';
	return new URL(url).pathname.match(/^\/media\/([0-9a-f]{64})(\.[^/]*)?$/)?.[1] ?? '';
}
