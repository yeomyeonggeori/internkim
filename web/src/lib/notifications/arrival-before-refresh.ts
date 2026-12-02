export type ArrivalBeforeRefresh = {
	go(path: string): void;
	refresh(): void;
};

export function arrivalBeforeRefresh(goTo: (path: string) => Promise<void>, refresh: () => void): ArrivalBeforeRefresh {
	let arriving: Promise<void> | null = null;
	return {
		go(path) {
			const arrived = goTo(path).catch((failure: unknown) =>
				console.warn('a notification did not open the page it points at', failure)
			);
			arriving = arrived;
			void arrived.then(() => {
				if (arriving === arrived) arriving = null;
			});
		},
		refresh() {
			if (!arriving) {
				refresh();
				return;
			}
			void arriving.then(refresh);
		}
	};
}
