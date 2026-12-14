import { newFilePath, objectAddress } from '../../web/src/lib/file-store/address';
import { TransferFailed, type StoreAccess, type TransferProgress } from '../../web/src/lib/file-store/store';
import { reasonOf } from './failure';
import { copyIntoStore, moveWithinStore, type RangedSource } from './transfer-store';
import type { Transfers, TransferWatcher } from './transfers';

export type KeptCopy = { path: string; sizeBytes: number };

export type FileRecord = {
	keep: (path: string, digest: string) => Promise<void>;
	copyOf: (digest: string, readerMemberID?: string) => Promise<KeptCopy | null>;
};

export type MessengerCopySettings = {
	companyID: string;
	access: StoreAccess;
	transfers: Transfers;
	record: FileRecord;
	report: (line: string) => void;
};

export type MessengerCopy = { digest: string; contentType: string; source: RangedSource };

export type ReadableCopy = { address: string; sizeBytes: number };

type Filling = { copied: Promise<KeptCopy>; listeners: Set<TransferProgress> };

export class MessengerCopies {
	private readonly fillings = new Map<string, Filling>();

	constructor(private readonly settings: MessengerCopySettings) {}

	async readableBy(memberID: string, digest: string): Promise<ReadableCopy | null> {
		const kept = await this.settings.record.copyOf(digest, memberID);
		return kept && { address: objectAddress(this.settings.access.projectURL, kept.path), sizeBytes: kept.sizeBytes };
	}

	keptCopyOf(digest: string): Promise<KeptCopy | null> {
		return this.settings.record.copyOf(digest);
	}

	fillFor(watcher: TransferWatcher, copy: MessengerCopy): void {
		this.settings.transfers.start(`${copy.digest}\n${watcher.memberID}`, watcher, async (progress) => {
			await this.filled(copy, progress);
			const readable = await this.readableBy(watcher.memberID, copy.digest);
			if (!readable) throw new TransferFailed(502, `the copy of ${copy.digest} was made and is not there`);
			return readable;
		});
	}

	filled(copy: MessengerCopy, onProgress?: TransferProgress): Promise<KeptCopy> {
		const filling = this.fillings.get(copy.digest) ?? this.startFilling(copy);
		if (onProgress) filling.listeners.add(onProgress);
		return filling.copied;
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

	private startFilling(copy: MessengerCopy): Filling {
		const listeners = new Set<TransferProgress>();
		const tellEachListener: TransferProgress = (copiedBytes, totalBytes) => {
			for (const listener of listeners) listener(copiedBytes, totalBytes);
		};
		const copied = this.copiedIntoTheStore(copy, tellEachListener).finally(() => this.fillings.delete(copy.digest));
		const filling = { copied, listeners };
		this.fillings.set(copy.digest, filling);
		return filling;
	}

	private async copiedIntoTheStore(copy: MessengerCopy, onProgress: TransferProgress): Promise<KeptCopy> {
		const { access, companyID, record, report } = this.settings;
		const path = newFilePath(companyID);
		try {
			const { sizeBytes } = await copyIntoStore(access, path, copy.contentType, copy.source, { onProgress, expectedDigest: copy.digest });
			await record.keep(path, copy.digest);
			return { path, sizeBytes };
		} catch (failure) {
			report(`messenger copy ${copy.digest} not filled: ${reasonOf(failure)}`);
			throw failure;
		}
	}
}

export function digestInURL(url: string): string {
	if (!URL.canParse(url)) return '';
	return new URL(url).pathname.match(/^\/media\/([0-9a-f]{64})(\.[^/]*)?$/)?.[1] ?? '';
}
