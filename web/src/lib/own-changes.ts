export type Change<Item> = (item: Item) => Item | undefined;

export type Answered<Answer, Item> = { answer: Answer; items: Item[]; changedKeys: string[] };

type Made<Item> = { key: string; change: Change<Item>; done: Promise<void>; settledAt?: number };

export class OwnChanges<Item> {
	private clock = 0;
	private made: Made<Item>[] = [];
	private readonly openQuestions = new Set<number>();
	private readonly keyOf: (item: Item) => string;

	constructor(keyOf: (item: Item) => string) {
		this.keyOf = keyOf;
	}

	make(key: string, change: Change<Item>, writing: Promise<unknown> = Promise.resolve()): Promise<void> {
		const made: Made<Item> = {
			key,
			change,
			done: writing.then(
				() => this.settle(made),
				(failure: unknown) => this.withdraw(made, failure)
			)
		};
		this.made.push(made);
		return made.done;
	}

	async asking<Answer>(ask: () => Promise<Answer>, itemsOf: (answer: Answer) => readonly Item[]): Promise<Answered<Answer, Item>> {
		const askedAt = ++this.clock;
		this.openQuestions.add(askedAt);
		try {
			const answer = await ask();
			return { answer, ...this.changedSince(askedAt, itemsOf(answer)) };
		} finally {
			this.openQuestions.delete(askedAt);
			this.forgetUnreachable();
		}
	}

	async settled(keys: readonly string[]): Promise<void> {
		const writing = this.made.filter((made) => made.settledAt === undefined && keys.includes(made.key));
		await Promise.allSettled(writing.map((made) => made.done));
	}

	applyTo(items: Item[], key: string, change: Change<Item>): Item[] {
		const changed = items.flatMap((item) => (this.keyOf(item) === key ? (change(item) ?? []) : [item]));
		const isUnchanged = changed.length === items.length && changed.every((item, index) => item === items[index]);
		return isUnchanged ? items : changed;
	}

	forget(): void {
		this.made = [];
	}

	private settle(made: Made<Item>): void {
		made.settledAt = ++this.clock;
		this.forgetUnreachable();
	}

	private withdraw(made: Made<Item>, failure: unknown): never {
		this.made = this.made.filter((candidate) => candidate !== made);
		throw failure;
	}

	private changedSince(askedAt: number, answered: readonly Item[]): { items: Item[]; changedKeys: string[] } {
		const standing = this.made.filter((made) => made.settledAt === undefined || made.settledAt > askedAt);
		const changedKeys = new Set<string>();
		const items = answered.flatMap((item) => {
			const key = this.keyOf(item);
			const changed = standing
				.filter((made) => made.key === key)
				.reduce<Item | undefined>((current, made) => current && made.change(current), item);
			if (changed !== item) changedKeys.add(key);
			return changed ?? [];
		});
		return { items, changedKeys: [...changedKeys] };
	}

	private forgetUnreachable(): void {
		const oldestOpenQuestion = Math.min(...this.openQuestions);
		this.made = this.made.filter((made) => made.settledAt === undefined || made.settledAt > oldestOpenQuestion);
	}
}
