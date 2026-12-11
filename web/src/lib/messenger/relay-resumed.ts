import type { CompanyEvent } from '$lib/company-event';

const relayResumedKind = 'relay.resumed';

export const relayResumed: CompanyEvent = { kind: relayResumedKind };

export function isRelayResumed(event: CompanyEvent): boolean {
	return event.kind === relayResumedKind;
}
