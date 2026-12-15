import { TransferFailed, type TransferProgress } from '$lib/file-store/store';
import type { HostAnswer, HostCall } from '$lib/host-bridge';

export type AskTheHost = (call: HostCall) => Promise<HostAnswer>;

type Transfer = Record<string, unknown>;

export function isGoneFromTheStore(failure: unknown): boolean {
	return failure instanceof TransferFailed && failure.status === 404;
}

function transferOf({ status, body }: HostAnswer): Transfer {
	const { transfer, error } = (body ?? {}) as { transfer?: Transfer; error?: unknown };
	if (status >= 400) throw new TransferFailed(status, typeof error === 'string' && error.trim() ? error : `the company computer answered ${status}`);
	if (transfer?.state === 'ready' || transfer?.state === 'pending') return transfer;
	throw new TransferFailed(502, 'the company computer answered without a transfer');
}

export async function transferThroughTheHost(
	ask: AskTheHost,
	call: HostCall,
	onProgress: TransferProgress = () => undefined
): Promise<Transfer> {
	let transfer = transferOf(await ask(call));
	while (transfer.state === 'pending') {
		onProgress(Number(transfer.copiedBytes ?? 0), Number(transfer.totalBytes ?? 0));
		transfer = transferOf(await ask(call).catch(() => ask(call)));
	}
	return transfer;
}
