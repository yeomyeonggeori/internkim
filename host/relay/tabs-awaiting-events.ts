import type { Answered } from './held-asks';

export type TellMember = (event: Record<string, unknown>) => void;

export type AddressTheTabSigns = (digest: string) => Promise<string>;

export function answerToTabAwaitingEvents(transferID: string, ask: () => Promise<Answered>, addressToSign: AddressTheTabSigns, tell: TellMember): Answered {
	void tellUntilSettled(transferID, ask, addressToSign, tell);
	return { status: 200, body: { transfer: { state: 'pending' } } };
}

async function tellUntilSettled(transferID: string, ask: () => Promise<Answered>, addressToSign: AddressTheTabSigns, tell: TellMember): Promise<void> {
	const askForTheTab = async (): Promise<Answered> => {
		const { status, body } = await ask();
		const { transfer } = body as { transfer?: { digest?: string } };
		if (!transfer?.digest) return { status, body };
		const { digest, ...result } = transfer;
		return { status, body: { transfer: { ...result, address: await addressToSign(digest) } } };
	};
	for (;;) {
		const { status, body } = await askForTheTab().catch((failure: unknown) => ({ status: 502, body: { error: String(failure) } }));
		const { error, transfer } = body as { error?: string; transfer?: { state: string } };
		if (!transfer) return tell({ kind: 'transfer.failed', transferID, status, error });
		const { state, ...result } = transfer;
		if (state === 'ready') return tell({ kind: 'transfer.done', transferID, result });
		tell({ kind: 'transfer.progress', transferID, ...result });
	}
}
