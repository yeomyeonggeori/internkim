type SignOutCleanup = () => void | Promise<void>;

const cleanups = new Set<SignOutCleanup>();

export function registerSignOutCleanup(cleanup: SignOutCleanup): () => void {
	cleanups.add(cleanup);
	return () => {
		cleanups.delete(cleanup);
	};
}

export async function runSignOutCleanups(): Promise<void> {
	const tasks: Promise<void>[] = [];
	for (const cleanup of cleanups) {
		try {
			const result = cleanup();
			if (result && typeof (result as Promise<void>).then === 'function') {
				tasks.push(
					(result as Promise<void>).catch((failure) => {
						console.warn('sign-out cleanup failed', failure);
					})
				);
			}
		} catch (failure) {
			console.warn('sign-out cleanup failed', failure);
		}
	}
	if (tasks.length > 0) await Promise.all(tasks);
}
