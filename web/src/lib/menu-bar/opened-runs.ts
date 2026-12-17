const openedRunsKeyPrefix = 'internkim.menu-bar.opened-runs:';

export function readOpenedRuns(scope: string): Set<string> {
	const stored = parsedJSON(localStorage.getItem(openedRunsKeyPrefix + scope));
	return new Set(Array.isArray(stored) ? stored.filter((value) => typeof value === 'string') : []);
}

export function keepOpenedRuns(scope: string, openedIDs: ReadonlySet<string>): void {
	localStorage.setItem(openedRunsKeyPrefix + scope, JSON.stringify([...openedIDs]));
}

function parsedJSON(stored: string | null): unknown {
	if (!stored) return null;
	try {
		return JSON.parse(stored);
	} catch (failure) {
		console.warn('the opened agent runs were unreadable and are forgotten', failure);
		return null;
	}
}
