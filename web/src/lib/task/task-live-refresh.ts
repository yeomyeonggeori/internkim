import { recordChangedEventKind, type CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import { isRelayResumed } from '$lib/messenger/relay-resumed';
import { markTaskSnapshotStale, taskSnapshotGeneration } from '../../routes/task/task-snapshot-storage';

const refreshDelayMilliseconds = 400;

export function subscribeTaskWrites(onWrite: (heardGeneration: number) => void): () => void {
	let refreshTimer: ReturnType<typeof setTimeout> | undefined;
	const stopListening = onCompanyEvent((event) => {
		if (!isATaskChange(event) && !isRelayResumed(event)) return;
		markTaskSnapshotStale();
		const heardGeneration = taskSnapshotGeneration();
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => onWrite(heardGeneration), refreshDelayMilliseconds);
	});
	return () => {
		stopListening();
		clearTimeout(refreshTimer);
	};
}

function isATaskChange(event: CompanyEvent): boolean {
	return event.kind === recordChangedEventKind && (event.subjects ?? []).includes('task');
}
