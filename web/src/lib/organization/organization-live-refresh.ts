import { recordChangedEventKind, type CompanyEvent } from '$lib/company-event';
import { onCompanyEvent } from '$lib/host-bridge';
import { isRelayResumed } from '$lib/messenger/relay-resumed';

const refreshDelayMilliseconds = 400;

export function subscribeOrganizationWrites(onWrite: () => void): () => void {
	let refreshTimer: ReturnType<typeof setTimeout> | undefined;
	const stopListening = onCompanyEvent((event) => {
		if (!isAnOrganizationChange(event) && !isRelayResumed(event)) return;
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => onWrite(), refreshDelayMilliseconds);
	});
	return () => {
		stopListening();
		clearTimeout(refreshTimer);
	};
}

export function isAnOrganizationChange(event: CompanyEvent): boolean {
	return event.kind === recordChangedEventKind && (event.subjects ?? []).includes('organization');
}
