import { callCompanyApp, type HostAnswer } from '$lib/host-bridge';
import { readSecretRequirement, type SecretRequirement } from '$lib/secret/secret';
import { readHandoffConversation, type HandoffConversation } from './handoff-conversation';
import type { HandoffInput, Viewport } from './handoff-input';

export type RedirectRequirement = {
	plugin: string;
	server: string;
	host: string;
	scopes: string[];
	authorizationURL: string;
};

export type HandoffWatch = {
	handoffID: string;
	place: 'browser' | 'desktop' | 'secret' | 'redirect';
	isTakenOver: boolean;
	step: string;
	app: string;
	signInOrigin: string;
	requirement: SecretRequirement | null;
	redirect: RedirectRequirement | null;
	conversation: HandoffConversation | null;
	expiresAt: string;
};

export type WatchAnswer =
	| { state: 'watching'; watch: HandoffWatch }
	| { state: 'missing'; conversation: HandoffConversation | null }
	| { state: 'refused' }
	| { state: 'failed'; reason: string };

export type FinishingOutcome = 'done' | 'abandoned';

export type ConsentCallback = { handoffID: string; outcome: FinishingOutcome; code: string };

export type FinishedConnection = { ending: FinishingOutcome | 'missing' | 'refused'; conversation: HandoffConversation | null };

export async function watchHandoff(handoffID: string, viewport: Viewport | null): Promise<WatchAnswer> {
	const answer = await callCompanyApp({
		capability: 'person.browser.handoff.watch',
		body: { handoffID, ...(viewport ? { viewport } : {}) }
	});
	if (answer.status === 404) return { state: 'missing', conversation: conversationIn(answer.body) };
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
	const answer = await askToFinish(handoffID, outcome, '');
	if (answer.status >= 400 && answer.status !== 404) throw new Error(`finishing the browser handoff returned ${answer.status}`);
}

function askToFinish(handoffID: string, outcome: FinishingOutcome, code: string): Promise<HostAnswer> {
	return callCompanyApp({ capability: 'person.browser.handoff.finish', body: { handoffID, outcome, ...(code ? { code } : {}) } });
}

export function consentCallbackOf(search: URLSearchParams): ConsentCallback | null {
	const handoffID = search.get('state') ?? '';
	if (!handoffID) return null;
	const code = search.get('code') ?? '';
	return { handoffID, outcome: code ? 'done' : 'abandoned', code };
}

export async function finishConnection(callback: ConsentCallback): Promise<FinishedConnection> {
	const { handoffID, outcome, code } = callback;
	const answer = await askToFinish(handoffID, outcome, code);
	const conversation = conversationIn(answer.body);
	if (answer.status === 404) return { ending: 'missing', conversation };
	if (answer.status === 403) return { ending: 'refused', conversation };
	if (answer.status >= 400) throw new Error(refusalReasonOf(answer.status, answer.body));
	return { ending: outcome, conversation };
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
		redirect: held.place === 'redirect' ? readRedirectRequirement(held.redirect) : null,
		conversation: conversationIn(held),
		expiresAt: held.expiresAt
	};
}

function conversationIn(body: unknown): HandoffConversation | null {
	return readHandoffConversation(recordOf(body).conversation);
}

function placeOf(offered: unknown): HandoffWatch['place'] {
	if (offered === 'desktop' || offered === 'secret' || offered === 'redirect') return offered;
	return 'browser';
}

function readRedirectRequirement(offered: unknown): RedirectRequirement | null {
	const held = recordOf(offered);
	const redirect = {
		plugin: textOf(held.plugin),
		server: textOf(held.server),
		host: textOf(held.host),
		scopes: Array.isArray(held.scopes) ? held.scopes.filter((scope): scope is string => typeof scope === 'string') : [],
		authorizationURL: textOf(held.authorizationURL)
	};
	return redirect.server && redirect.host && isSecureAddress(redirect.authorizationURL) ? redirect : null;
}

function isSecureAddress(address: string): boolean {
	return URL.canParse(address) && new URL(address).protocol === 'https:';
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
