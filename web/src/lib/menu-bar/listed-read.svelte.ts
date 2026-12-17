export type ListedState = 'loading' | 'listed' | 'failed';

export class ListedRead<Item> {
	state = $state<ListedState>('loading');
	items = $state.raw<Item[]>([]);
	private reading: Promise<void> | null = null;
	private readsForgotten = 0;

	constructor(
		private readonly readItems: () => Promise<Item[]>,
		private readonly purpose: string
	) {}

	read = (): Promise<void> => {
		if (this.reading) return this.reading;
		const reading = this.readOnce().finally(() => {
			if (this.reading === reading) this.reading = null;
		});
		this.reading = reading;
		return reading;
	};

	forget = (): void => {
		this.readsForgotten += 1;
		this.reading = null;
		this.items = [];
		this.state = 'loading';
	};

	private async readOnce(): Promise<void> {
		const readsForgotten = this.readsForgotten;
		try {
			const items = await this.readItems();
			if (readsForgotten !== this.readsForgotten) return;
			this.items = items;
			this.state = 'listed';
		} catch (failure) {
			if (readsForgotten !== this.readsForgotten) return;
			console.warn(`the menu bar did not read ${this.purpose}`, failure);
			this.state = 'failed';
		}
	}
}
