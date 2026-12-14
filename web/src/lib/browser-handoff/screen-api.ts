import { callCompanyApp } from '$lib/host-bridge';

export type ScreenAnswer =
	| { state: 'watching' }
	| { state: 'taken'; handoffID: string }
	| { state: 'closed' }
	| { state: 'failed'; reason: string };

export async function watchScreen(): Promise<ScreenAnswer> {
	return screenAnswerOf(await callCompanyApp({ capability: 'person.browser.screen.watch', body: {} }));
}

export async function takeScreenOver(): Promise<ScreenAnswer> {
	return screenAnswerOf(await callCompanyApp({ capability: 'person.browser.screen.take_over', body: {} }));
}

export function screenAnswerOf(answer: { status: number; body: unknown }): ScreenAnswer {
	const { handoffID, error } = recordOf(answer.body);
	if (answer.status === 404) return { state: 'closed' };
	if (answer.status !== 200) return { state: 'failed', reason: typeof error === 'string' && error !== '' ? error : `the device answered ${answer.status}` };
	return typeof handoffID === 'string' && handoffID !== '' ? { state: 'taken', handoffID } : { state: 'watching' };
}

function recordOf(offered: unknown): Record<string, unknown> {
	return typeof offered === 'object' && offered !== null ? { ...offered } : {};
}
