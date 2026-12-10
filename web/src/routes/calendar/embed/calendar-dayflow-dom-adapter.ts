export function dayTaskEventSelectorForID(eventID: string): string {
	const escapedEventID = cssEscape(eventID);
	return `[data-calendar-event-id="${escapedEventID}"], [data-event-id="${escapedEventID}"], [data-event-id^="${escapedEventID}::"]`;
}

function cssEscape(value: string): string {
	if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value);
	return value.replaceAll('\\', '\\\\').replace(/["'./:[\],=]/g, (character) => `\\${character}`);
}
