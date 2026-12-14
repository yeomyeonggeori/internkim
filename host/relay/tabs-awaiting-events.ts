import type { Answered } from './held-asks';

export type TellMember = (event: Record<string, unknown>) => void;

export function answerToTabAwaitingEvents(transferID: string, ask: () => Promise<Answered>, tell: TellMember): Answered {
	void tellUntilSettled(transferID, ask, tell);
	return { status: 200, body: { transfer: { state: 'pending' } } };
}

async function tellUntilSettled(transferID: string, ask: () => Promise<Answered>, tell: TellMember): Promise<void> {
	for (;;) {
		const { status, body } = await ask().catch((failure: unknown) => ({ status: 502, body: { error: String(failure) } }));
		const { error, transfer } = body as { error?: string; transfer?: { state: string } };
		if (!transfer) return tell({ kind: 'transfer.failed', transferID, status, error });
		const { state, ...result } = transfer;
		if (state === 'ready') return tell({ kind: 'transfer.done', transferID, result });
		tell({ kind: 'transfer.progress', transferID, ...result });
	}
}
