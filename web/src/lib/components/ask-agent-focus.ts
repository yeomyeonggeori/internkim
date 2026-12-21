export function focusAskAgent(): void {
	const fields = document.querySelectorAll<HTMLInputElement>('[data-ask-agent]');
	const shown = [...fields].find((field) => field.offsetParent !== null);
	shown?.focus();
}
