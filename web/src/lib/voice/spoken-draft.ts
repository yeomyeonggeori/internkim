export function spokenInto(draft: string, spoken: string): string {
	const written = draft.trimEnd();
	return written ? `${written} ${spoken}` : spoken;
}
