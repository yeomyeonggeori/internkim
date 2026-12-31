import { newFilePath, readableForSeconds } from '../../web/src/lib/file-store/address';
import type { StoreAccess, TransferProgress } from '../../web/src/lib/file-store/store';
import { reasonOf } from './failure';
import { copyIntoStore, copyWithinStore, moveWithinStore, signedReadURL, type RangedSource } from './transfer-store';

export type KeptCopy = { path: string; sizeBytes: number };

export type FileRecord = {
	keep: (path: string, digest: string, isMessengerAttachment: boolean) => Promise<void>;
	copyOf: (digest: string) => Promise<KeptCopy | null>;
};

export type FileCopySettings = {
	companyID: string;
	access: StoreAccess;
	record: FileRecord;
	report: (line: string) => void;
};

export type OriginalContent = { contentType: string; source: RangedSource };

export type FileOriginal = {
	digest: string;
	read: () => Promise<OriginalContent>;
	isCheaperToCopyThanToLookFor?: boolean;
	isMessengerAttachment?: boolean;
};

export type OpenedCopy = { address: string; sizeBytes: number };

type Opening = { opened: Promise<OpenedCopy>; listeners: Set<TransferProgress>; isAnsweredUntil: number };

const addressAnsweredAgainSeconds = 5 * 60;

export class FileCopies {
	private readonly openings = new Map<string, Opening>();

	constructor(private readonly settings: FileCopySettings) {}

	opened(original: FileOriginal, onProgress: TransferProgress = () => undefined): Promise<OpenedCopy> {
		this.forgetAddressesNoLongerAnswered();
		const opening = this.openings.get(original.digest) ?? this.startOpening(original);
		opening.listeners.add(onProgress);
		return opening.opened;
	}

	keptCopyOf(digest: string): Promise<KeptCopy | null> {
		return this.settings.record.copyOf(digest);
	}

	async keepStoredAttachment(storedPath: string, digest: string, staysUploaded = false): Promise<void> {
		const { access, companyID, record, report } = this.settings;
		const isWhereFilesSit = storedPath.startsWith(`${companyID}/file/`);
		const path = isWhereFilesSit ? storedPath : newFilePath(companyID);
		try {
			if (!isWhereFilesSit) await (staysUploaded ? copyWithinStore : moveWithinStore)(access, storedPath, path);
			await record.keep(path, digest, true);
		} catch (failure) {
			report(`the upload at ${storedPath} did not become the copy of ${digest}: ${reasonOf(failure)}`);
		}
	}

	private forgetAddressesNoLongerAnswered(): void {
		for (const [digest, { isAnsweredUntil }] of this.openings) if (isAnsweredUntil < Date.now()) this.openings.delete(digest);
	}

	private startOpening(original: FileOriginal): Opening {
		const listeners = new Set<TransferProgress>();
		const tellEachListener: TransferProgress = (copiedBytes, totalBytes) => {
			for (const listener of listeners) listener(copiedBytes, totalBytes);
		};
		const opening = { opened: this.foundOrCopied(original, tellEachListener), listeners, isAnsweredUntil: Number.POSITIVE_INFINITY };
		this.openings.set(original.digest, opening);
		opening.opened.then(
			() => {
				opening.isAnsweredUntil = Date.now() + addressAnsweredAgainSeconds * 1000;
				listeners.clear();
			},
			() => this.openings.delete(original.digest)
		);
		return opening;
	}

	private async foundOrCopied(original: FileOriginal, onProgress: TransferProgress): Promise<OpenedCopy> {
		const { digest } = original;
		const kept = original.isCheaperToCopyThanToLookFor ? null : await this.keptCopyOf(digest);
		if (kept) return { address: await this.addressOf(kept.path), sizeBytes: kept.sizeBytes };
		try {
			return await this.copiedIntoTheStore(original, onProgress);
		} catch (failure) {
			this.settings.report(`copy ${digest} not filled: ${reasonOf(failure)}`);
			throw failure;
		}
	}

	private async copiedIntoTheStore({ digest, read, isMessengerAttachment }: FileOriginal, onProgress: TransferProgress): Promise<OpenedCopy> {
		const { access, companyID, record } = this.settings;
		const path = newFilePath(companyID);
		const { contentType, source } = await read();
		const { sizeBytes } = await copyIntoStore(access, path, contentType, source, { onProgress, expectedDigest: digest });
		const [address] = await Promise.all([this.addressOf(path), record.keep(path, digest, isMessengerAttachment ?? false)]);
		return { address, sizeBytes };
	}

	private addressOf(path: string): Promise<string> {
		return signedReadURL(this.settings.access, path, readableForSeconds + addressAnsweredAgainSeconds);
	}
}

export function digestInURL(url: string): string {
	if (!URL.canParse(url)) return '';
	return new URL(url).pathname.match(/^\/media\/([0-9a-f]{64})(\.[^/]*)?$/)?.[1] ?? '';
}
