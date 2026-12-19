import { frameOf, type Frame } from '$lib/host-presence';
import type { Locale } from '$lib/i18n/locale';
import { finishHandoff, type FinishingOutcome } from '$lib/browser-handoff/handoff-api';
import { gatewayURL, supabase } from '$lib/supabase';
import { supabaseMember } from '$lib/supabase-session';
import { tauriDesktopControl } from './desktop-control-tauri';
import { isInsideTauriDesktopShell, shellPlatform } from './shell';

export type DesktopWork = { program?: string; arguments: string[]; text?: string };
export type DesktopAnswer = { output: string; usage?: string } | { refusal: string };
export type DesktopControlState = { isAllowed: boolean; accessibility: string | null; runs: string[] };
export type RunDesktopWork = (work: DesktopWork) => Promise<DesktopAnswer>;
export type AnswerNeededWork = (needs: string, work: unknown) => Promise<unknown>;
export type HandoffFinishing = { handoffID: string; outcome: FinishingOutcome };
export type FinishHandoff = (handoffID: string, outcome: FinishingOutcome) => Promise<void>;

export type DesktopControlPlugin = {
	state(): Promise<DesktopControlState>;
	allow(language: Locale): Promise<DesktopControlState>;
	askOnce(language: Locale): Promise<DesktopControlState>;
	disallow(): Promise<DesktopControlState>;
	run: RunDesktopWork;
	answer: AnswerNeededWork;
	openPermissionGuide(): Promise<DesktopAnswer>;
	onChanged(listener: (isAllowed: boolean) => void): Promise<() => void>;
	onHandoffFinishing(listener: (finishing: HandoffFinishing) => void): Promise<() => void>;
};

export type WorkSocket = {
	send(frame: string): void;
	close(): void;
	onOpen(listener: () => void): void;
	onFrame(listener: (data: unknown) => void): void;
	onClose(listener: () => void): void;
};

export type DesktopOwner = { companyID: string; accessToken: string };

export type DesktopWorkers = Pick<DesktopControlPlugin, 'run' | 'answer'>;

export type DesktopSocketWiring = {
	plugin: DesktopWorkers & Pick<DesktopControlPlugin, 'state' | 'onChanged'>;
	owner(): Promise<DesktopOwner | null>;
	gatewayURL(): string;
	openSocket(url: string, protocols: string[]): WorkSocket;
	later(callback: () => void, milliseconds: number): void;
	every(callback: () => void, milliseconds: number): () => void;
};

type HandedWork = { requestID: string; needs?: string; isAside: boolean; work: unknown };
type WorkResult = { status: number; body: unknown };

export const desktopRunsParameter = 'runs';
export const desktopAnswersProbesParameter = 'answersProbes';
const tokenProtocol = 'internkim.bearer.';
const answeredStatus = 200;
const mayHaveRunStatus = 502;
const firstRedialMilliseconds = 1_000;
const longestRedialMilliseconds = 30_000;
const pingFrame = JSON.stringify({ kind: 'ping' });
const aliveFrame = JSON.stringify({ kind: 'alive' });
const pingEveryMilliseconds = 25_000;

export async function desktopControlShell(): Promise<DesktopControlPlugin | null> {
	return isInsideTauriDesktopShell() ? tauriDesktopControl() : null;
}

let asking: Promise<DesktopControlState | null> | undefined;

export function askToUseThisComputerOnce(language: Locale): Promise<DesktopControlState | null> {
	const current = (asking ??= askThisComputer(language).finally(() => {
		asking = undefined;
	}));
	return current;
}

async function askThisComputer(language: Locale): Promise<DesktopControlState | null> {
	const plugin = await desktopControlShell();
	return plugin ? askOnceAndGuide(plugin, language, shellPlatform()) : null;
}

export async function askOnceAndGuide(
	plugin: Pick<DesktopControlPlugin, 'state' | 'askOnce' | 'openPermissionGuide'>,
	language: Locale,
	platform: string
): Promise<DesktopControlState> {
	const known = await plugin.state();
	if (known.isAllowed) return known;
	const state = await plugin.askOnce(language);
	await guideToAccessibilityWhenNeeded(plugin, state, platform);
	return state;
}

export async function guideToAccessibilityWhenNeeded(
	plugin: Pick<DesktopControlPlugin, 'openPermissionGuide'>,
	state: DesktopControlState,
	platform: string
): Promise<void> {
	if (!needsAccessibility(state, platform)) return;
	const answer = await plugin.openPermissionGuide();
	if ('refusal' in answer) console.warn('the Accessibility settings did not open', answer.refusal);
}

export function needsAccessibility(state: DesktopControlState, platform: string): boolean {
	return platform === 'macos' && state.isAllowed && state.accessibility !== 'granted';
}

export function keepDesktopControlled(): () => void {
	let stop = () => {};
	let isStopped = false;
	desktopControlShell().then(
		(plugin) => {
			if (!plugin || isStopped) return;
			const stopHolding = holdDesktopSocket(liveWiring(plugin));
			const stopFinishing = finishHandoffsFromTheBar(plugin, finishHandoff);
			stop = () => {
				stopHolding();
				stopFinishing();
			};
		},
		(failure: unknown) => console.warn('this computer is not offering itself to internkim', failure)
	);
	return () => {
		isStopped = true;
		stop();
	};
}

export function finishHandoffsFromTheBar(plugin: Pick<DesktopControlPlugin, 'onHandoffFinishing'>, finish: FinishHandoff): () => void {
	let stopListening = () => {};
	let isStopped = false;
	plugin
		.onHandoffFinishing(({ handoffID, outcome }) => {
			finish(handoffID, outcome).catch((failure: unknown) => console.warn('the browser handoff was not finished from the bar', failure));
		})
		.then(
			(stop) => {
				if (isStopped) stop();
				else stopListening = stop;
			},
			(failure: unknown) => console.warn('the handoff bar is not being followed', failure)
		);
	return () => {
		isStopped = true;
		stopListening();
	};
}

export function holdDesktopSocket(wiring: DesktopSocketWiring): () => void {
	const holder = new DesktopSocketHolder(wiring);
	holder.start();
	return () => holder.stop();
}

class DesktopSocketHolder {
	private socket: WorkSocket | undefined;
	private isAllowed = false;
	private isStopped = false;
	private redialsInARow = 0;
	private stopListening = () => {};
	private stopPinging = () => {};
	private runs: Promise<string[]> = Promise.resolve([]);

	constructor(private readonly wiring: DesktopSocketWiring) {}

	start(): void {
		this.wiring.plugin.onChanged((isAllowed) => this.follow(isAllowed)).then(
			(stopListening) => {
				if (this.isStopped) stopListening();
				else this.stopListening = stopListening;
			},
			(failure: unknown) => console.warn('the desktop-control switch is not being followed', failure)
		);
		const state = this.wiring.plugin.state();
		this.runs = state.then(
			(read) => read.runs,
			() => []
		);
		state.then(
			(read) => this.follow(read.isAllowed),
			(failure: unknown) => console.warn('the desktop-control switch could not be read', failure)
		);
	}

	stop(): void {
		this.isStopped = true;
		this.stopListening();
		this.hangUp();
	}

	private follow(isAllowed: boolean): void {
		this.isAllowed = isAllowed;
		if (isAllowed) this.dialWhenWanted();
		else this.hangUp();
	}

	private isWanted(): boolean {
		return this.isAllowed && !this.isStopped && !this.socket;
	}

	private dialWhenWanted(): void {
		this.dial().catch((failure: unknown) => {
			console.warn('the desktop socket did not open', failure);
			this.redialLater();
		});
	}

	private async dial(): Promise<void> {
		if (!this.isWanted()) return;
		const owner = await this.wiring.owner();
		const runs = await this.runs;
		const address = this.wiring.gatewayURL();
		if (!owner || !address || !this.isWanted()) return;
		const socket = this.wiring.openSocket(desktopURL(address, owner.companyID, runs), [tokenProtocol + owner.accessToken]);
		this.socket = socket;
		serveDesktopWork(socket, this.wiring.plugin);
		socket.onOpen(() => {
			this.redialsInARow = 0;
			this.keepPinging(socket);
		});
		socket.onClose(() => this.dropped(socket));
	}

	private keepPinging(socket: WorkSocket): void {
		let isAnswered = true;
		socket.onFrame((data) => {
			if (frameOf(data)?.kind === 'pong') isAnswered = true;
		});
		this.stopPinging();
		this.stopPinging = this.wiring.every(() => {
			if (!isAnswered) {
				socket.close();
				this.dropped(socket);
				return;
			}
			isAnswered = false;
			socket.send(pingFrame);
		}, pingEveryMilliseconds);
	}

	private dropped(socket: WorkSocket): void {
		if (this.socket !== socket) return;
		this.stopPinging();
		this.socket = undefined;
		this.redialLater();
	}

	private redialLater(): void {
		if (!this.isWanted()) return;
		this.redialsInARow += 1;
		const delay = Math.min(firstRedialMilliseconds * 2 ** (this.redialsInARow - 1), longestRedialMilliseconds);
		this.wiring.later(() => this.dialWhenWanted(), delay);
	}

	private hangUp(): void {
		this.stopPinging();
		const socket = this.socket;
		this.socket = undefined;
		socket?.close();
	}
}

function desktopURL(address: string, companyID: string, runs: string[]): string {
	const url = `${address.replace(/\/+$/, '')}/company/${encodeURIComponent(companyID)}/desktop?${desktopAnswersProbesParameter}=1`;
	if (runs.length === 0) return url;
	return `${url}&${desktopRunsParameter}=${runs.map(encodeURIComponent).join(',')}`;
}

export function serveDesktopWork(socket: WorkSocket, workers: DesktopWorkers): void {
	socket.onOpen(() => announceRoom(socket, 1));
	socket.onFrame((data) => {
		const frame = frameOf(data);
		if (frame?.kind === 'probe') socket.send(aliveFrame);
		const handed = handedWorkOf(frame);
		if (handed) void answerHandedWork(socket, workers, handed);
	});
}

async function answerHandedWork(socket: WorkSocket, workers: DesktopWorkers, handed: HandedWork): Promise<void> {
	if (!handed.isAside) announceRoom(socket, 0);
	const { status, body } = handed.needs
		? await answerNeededWork(workers.answer, handed.needs, handed.work)
		: await answerDesktopWork(workers.run, handed.work);
	socket.send(JSON.stringify({ kind: 'result', requestID: handed.requestID, status, body }));
	if (!handed.isAside) announceRoom(socket, 1);
}

async function answerNeededWork(answer: AnswerNeededWork, needs: string, work: unknown): Promise<WorkResult> {
	try {
		return { status: answeredStatus, body: await answer(needs, work) };
	} catch (failure) {
		return { status: mayHaveRunStatus, body: { error: reasonOf(failure) } };
	}
}

async function answerDesktopWork(run: RunDesktopWork, handedWork: unknown): Promise<WorkResult> {
	const work = desktopWorkOf(handedWork);
	const body = work ? await answerOf(run, work) : { refusal: 'the work named no arguments' };
	return { status: answeredStatus, body };
}

async function answerOf(run: RunDesktopWork, work: DesktopWork): Promise<DesktopAnswer> {
	try {
		return await run(work);
	} catch (failure) {
		return { refusal: `this computer could not run the work: ${reasonOf(failure)}` };
	}
}

function reasonOf(failure: unknown): string {
	return failure instanceof Error ? failure.message : String(failure);
}

function announceRoom(socket: WorkSocket, free: number): void {
	socket.send(JSON.stringify({ kind: 'ready', free }));
}

function handedWorkOf(frame: Frame | null): HandedWork | null {
	if (frame?.kind !== 'work' || typeof frame.requestID !== 'string' || frame.requestID === '') return null;
	const { requestID, needs, work } = frame;
	const isAside = frame.isAside === true;
	return typeof needs === 'string' && needs !== '' ? { requestID, needs, isAside, work } : { requestID, isAside, work };
}

function desktopWorkOf(value: unknown): DesktopWork | null {
	if (typeof value !== 'object' || value === null) return null;
	const record: Record<string, unknown> = { ...value };
	const { program, arguments: words, text } = record;
	if (!Array.isArray(words) || !words.every((word) => typeof word === 'string')) return null;
	return {
		arguments: words,
		...(typeof program === 'string' ? { program } : {}),
		...(typeof text === 'string' ? { text } : {})
	};
}

function liveWiring(plugin: DesktopControlPlugin): DesktopSocketWiring {
	return {
		plugin,
		owner: signedInDesktopOwner,
		gatewayURL,
		openSocket: (url, protocols) => workSocketOf(new WebSocket(url, protocols)),
		later: (callback, milliseconds) => void setTimeout(callback, milliseconds),
		every: (callback, milliseconds) => {
			const timer = setInterval(callback, milliseconds);
			return () => clearInterval(timer);
		}
	};
}

async function signedInDesktopOwner(): Promise<DesktopOwner | null> {
	const { data } = await supabase().auth.getSession();
	const accessToken = data.session?.access_token;
	if (!accessToken) return null;
	const { companyID } = await supabaseMember();
	return companyID ? { companyID, accessToken } : null;
}

function workSocketOf(socket: WebSocket): WorkSocket {
	return {
		send: (frame) => socket.send(frame),
		close: () => socket.close(),
		onOpen: (listener) => socket.addEventListener('open', listener),
		onFrame: (listener) => socket.addEventListener('message', (message) => listener(message.data)),
		onClose: (listener) => socket.addEventListener('close', listener)
	};
}
