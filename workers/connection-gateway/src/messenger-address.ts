export type CompanyOfSlug = (slug: string) => Promise<string | null>;

const rememberedMilliseconds = 60_000;
const unknownRememberedMilliseconds = 5_000;
const defaultMaxRememberedEntries = 1024;

type Remembered = { companyID: string | null; until: number };

export class MessengerAddresses {
	private readonly remembered = new Map<string, Remembered>();
	private readonly asking = new Map<string, Promise<string | null>>();
	private readonly maxEntries: number;

	constructor(
		private readonly ask: CompanyOfSlug,
		private readonly now: () => number = Date.now,
		maxEntries: number = defaultMaxRememberedEntries
	) {
		this.maxEntries = Math.max(1, maxEntries);
	}

	async companyOf(slug: string): Promise<string | null> {
		const now = this.now();
		const kept = this.remembered.get(slug);
		if (kept) {
			if (kept.until > now) {
				this.remembered.delete(slug);
				this.remembered.set(slug, kept);
				return kept.companyID;
			}
			this.remembered.delete(slug);
		}
		const inFlight = this.asking.get(slug);
		if (inFlight) return inFlight;

		const pending = this.ask(slug)
			.then((companyID) => {
				this.remember(slug, companyID);
				return companyID;
			})
			.finally(() => {
				if (this.asking.get(slug) === pending) this.asking.delete(slug);
			});
		this.asking.set(slug, pending);
		return pending;
	}

	private remember(slug: string, companyID: string | null): void {
		const now = this.now();
		const ttl = companyID === null ? unknownRememberedMilliseconds : rememberedMilliseconds;
		this.remembered.delete(slug);
		this.remembered.set(slug, { companyID, until: now + ttl });
		if (this.remembered.size <= this.maxEntries) return;
		for (const [key, entry] of this.remembered) {
			if (entry.until <= now) this.remembered.delete(key);
		}
		while (this.remembered.size > this.maxEntries) {
			const oldest = this.remembered.keys().next();
			if (oldest.done) return;
			this.remembered.delete(oldest.value);
		}
	}
}
