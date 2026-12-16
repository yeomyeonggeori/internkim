import { callCompanyApp } from '$lib/host-bridge';
import { readSecretRequirement, type SecretRequirement } from '$lib/secret/secret';
import type { HandoffInput, Viewport } from './handoff-input';

export type HandoffWatch = {
	handoffID: string;
	place: 'browser' | 'desktop' | 'secret';
	isTakenOver: boolean;
	step: string;
	app: string;
	signInOrigin: string;
	requirement: SecretRequirement | null;
	expiresAt: string;
};

export type WatchAnswer =
	| { state: 'watching'; watch: HandoffWatch }
	| { state: 'missing' }
	| { state: 'refused' }
	| { state: 'failed'; reason: string };

export type FinishingOutcome = 'done' | 'abandoned';

export async function watchHandoff(handoffID: string, viewport: Viewport | null): Promise<WatchAnswer> {
	const answer = await callCompanyApp({
		capability: 'person.browser.handoff.watch',
		body: { handoffID, ...(viewport ? { viewport } : {}) }
	});
	if (answer.status === 404) return { state: 'missing' };
	if (answer.status === 403) return { state: 'refused' };
	if (answer.status !== 200) return { state: 'failed', reason: refusalReasonOf(answer.status, answer.body) };
	const watch = readHandoffWatch(answer.body);
	if (!watch) throw new Error(`watching the browser handoff returned ${answer.status}`);
	return { state: 'watching', watch };
}

export async function sendHandoffInputs(handoffID: string, inputs: HandoffInput[]): Promise<void> {
	const answer = await callCompanyApp({ capability: 'person.browser.handoff.input', body: { handoffID, inputs } });
	if (answer.status >= 400) throw new Error(refusalReasonOf(answer.status, answer.body));
}

export async function finishHandoff(handoffID: string, outcome: FinishingOutcome): Promise<void> {
	const answer = await callCompanyApp({ capability: 'person.browser.handoff.finish', body: { handoffID, outcome } });
	if (answer.status >= 400 && answer.status !== 404) throw new Error(`finishing the browser handoff returned ${answer.status}`);
}

export function readHandoffWatch(offered: unknown): HandoffWatch | null {
	const held = recordOf(offered);
	if (typeof held.handoffID !== 'string' || typeof held.expiresAt !== 'string') return null;
	return {
		handoffID: held.handoffID,
		place: placeOf(held.place),
		isTakenOver: held.isTakenOver === true,
		step: textOf(held.step),
		app: textOf(held.app),
		signInOrigin: textOf(held.signInOrigin),
		requirement: held.place === 'secret' ? readSecretRequirement(held.requirement) : null,
		expiresAt: held.expiresAt
	};
}

function placeOf(offered: unknown): HandoffWatch['place'] {
	if (offered === 'desktop' || offered === 'secret') return offered;
	return 'browser';
}

function textOf(offered: unknown): string {
	return typeof offered === 'string' ? offered : '';
}

function refusalReasonOf(status: number, body: unknown): string {
	const error = recordOf(body).error;
	return typeof error === 'string' && error !== '' ? error : `the device answered ${status}`;
}

function recordOf(offered: unknown): Record<string, unknown> {
	if (typeof offered !== 'object' || offered === null) return {};
	return Object.fromEntries(Object.entries(offered));
}
