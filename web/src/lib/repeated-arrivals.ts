import { messageArrivedEventKind, type CompanyEvent } from '$lib/company-event';

export function createRepeatedArrivalFilter(rememberedLimit: number): (event: CompanyEvent) => boolean {
	const carriedByMessageID = new Map<string, boolean>();
	return (event) => {
		if (event.kind !== messageArrivedEventKind || !event.messageID) return false;
		const carries = event.message !== undefined;
		const remembered = carriedByMessageID.get(event.messageID);
		if (remembered === true || (remembered === false && !carries)) return true;
		carriedByMessageID.delete(event.messageID);
		carriedByMessageID.set(event.messageID, carries);
		if (carriedByMessageID.size > rememberedLimit) {
			const oldest = carriedByMessageID.keys().next().value;
			if (oldest !== undefined) carriedByMessageID.delete(oldest);
		}
		return false;
	};
}
