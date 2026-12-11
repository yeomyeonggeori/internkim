export const hostHoldMilliseconds = 15_000;

export class HostArrivals {
	private readonly waiting = new Set<() => void>();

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
