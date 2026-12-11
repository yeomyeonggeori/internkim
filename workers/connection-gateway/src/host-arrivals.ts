export const hostHoldMilliseconds = 15_000;
export const hostSeenRecentlyMilliseconds = 2 * 60_000;

export class HostArrivals {
	private readonly waiting = new Set<() => void>();

	constructor(private readonly limit: number) {}

	get isFull(): boolean {
		return this.waiting.size >= this.limit;
	}

	whenOneConnects(boundMilliseconds: number): Promise<void> {
		return new Promise((settle) => {
			const release = (): void => {
				clearTimeout(bound);
				this.waiting.delete(release);
				settle();
			};
			const bound = setTimeout(release, boundMilliseconds);
			this.waiting.add(release);
		});
	}

	announce(): void {
		for (const release of [...this.waiting]) release();
	}
}
