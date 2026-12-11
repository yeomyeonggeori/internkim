export type HostSession = { companyID: string; accessToken: string; expiresAt: number };

type HostSessionSource = {
	credential: () => Promise<string>;
	exchange: (credential: string) => Promise<HostSession>;
	nowSeconds?: () => number;
};

const renewalMarginSeconds = 300;

export type HostSessionKeeper = {
	current: () => HostSession;
	keepFresh: () => Promise<boolean>;
};

export async function keepHostSession(source: HostSessionSource): Promise<HostSessionKeeper> {
	const nowSeconds = source.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
	let mintedFrom = await source.credential();
	let session = await source.exchange(mintedFrom);

	async function keepFresh(): Promise<boolean> {
		const credential = await source.credential();
		const isExpiring = session.expiresAt - nowSeconds() <= renewalMarginSeconds;
		if (credential === mintedFrom && !isExpiring) return false;
		session = await source.exchange(credential);
		mintedFrom = credential;
		return true;
	}

	return { current: () => session, keepFresh };
}

export type HoldingAnswer = { data: unknown; error: { message: string } | null; status: number };

export class NoLongerHolds extends Error {}

export async function confirmStillHolding(askWhetherItHolds: () => PromiseLike<HoldingAnswer>): Promise<void> {
	const answer = await askWhetherItHolds();
	if (answer.status === 401 || answer.status === 403) {
		throw new NoLongerHolds(`the central plane refused this computer's session (${answer.status})`);
	}
	if (answer.error) throw new Error(`asking whether this computer still holds its company: ${answer.error.message}`);
	if (answer.data === false) throw new NoLongerHolds('the central plane answers that another box holds the company');
	if (answer.data !== true) throw new NoLongerHolds('the central plane answers that this computer is no longer its company\'s');
}

export async function letGoUnlessStillHolding(askWhetherItHolds: () => PromiseLike<HoldingAnswer>, letGo: (reason: string) => void): Promise<void> {
	try {
		await confirmStillHolding(askWhetherItHolds);
	} catch (refusal) {
		if (!(refusal instanceof NoLongerHolds)) {
			console.error(`${refusal instanceof Error ? refusal.message : refusal}; still holding the company, and asking again in a minute`);
			return;
		}
		letGo(refusal.message);
	}
}
