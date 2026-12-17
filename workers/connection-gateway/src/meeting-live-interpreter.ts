import type { LiveTranslation, LiveTranslationOpener } from './live-translation';

export const paddingSilenceMilliseconds = 3_000;
const paddingChunkMilliseconds = 100;
const inputBytesPerSecond = 32_000;
const outputBytesPerSecond = 48_000;
const outputLagMilliseconds = 600;
const burstGapMilliseconds = 1_500;
const drainCheckMilliseconds = 500;
const loudestSilence = 0.004;

export type LiveInterpreterListener = {
	onTranslation: (key: string, target: string, text: string) => void;
	onAudio: (key: string, target: string, pcm: Uint8Array) => void;
	onFailure: (reason: string) => void;
};

export type MeteredUsage = { inputSeconds: number; outputSeconds: number };

type HeardUtterance = { key: string; startedAt: number; endedAt: number | null; lastOutputAt: number | null; target: string | null };

type Burst = { key: string; lastAt: number };

type Direction = { target: string; session: LiveTranslation | null; burst: Burst | null };

export class LiveInterpreter {
	private readonly directions: Direction[];
	private heard: HeardUtterance[] = [];
	private paddingTimer: ReturnType<typeof setInterval> | null = null;
	private idleTimer: ReturnType<typeof setTimeout> | null = null;
	private inputBytes = 0;
	private outputBytes = 0;

	constructor(
		private readonly open: LiveTranslationOpener,
		languages: [string, string],
		private readonly instructions: string,
		private readonly listener: LiveInterpreterListener,
		private readonly now: () => number = Date.now
	) {
		this.directions = languages.map((target) => ({ target, session: null, burst: null }));
	}

	speak(key: string, pcm: Uint8Array): void {
		this.stopPadding();
		if (!this.heard.some((utterance) => utterance.key === key)) {
			this.heard.push({ key, startedAt: this.now(), endedAt: null, lastOutputAt: null, target: null });
		}
		this.send(pcm);
	}

	endSpeech(key: string): void {
		const utterance = this.heard.find((candidate) => candidate.key === key);
		if (utterance !== undefined) utterance.endedAt = this.now();
		this.padWithSilence();
	}

	forget(key: string): void {
		this.heard = this.heard.filter((utterance) => utterance.key !== key);
		for (const direction of this.directions) {
			if (direction.burst?.key === key) direction.burst = null;
		}
	}

	isIdle(): boolean {
		const at = this.now();
		const isStillHearing = this.heard.some((utterance) => utterance.endedAt === null || at - utterance.endedAt < paddingSilenceMilliseconds);
		return !isStillHearing && at - this.lastHeardOutputAt() >= burstGapMilliseconds;
	}

	takeMeteredUsage(): MeteredUsage {
		const usage = { inputSeconds: this.inputBytes / inputBytesPerSecond, outputSeconds: this.outputBytes / outputBytesPerSecond };
		this.inputBytes = 0;
		this.outputBytes = 0;
		return usage;
	}

	close(): void {
		this.stopPadding();
		if (this.idleTimer !== null) clearTimeout(this.idleTimer);
		this.closeSessions();
	}

	private closeSessions(): void {
		for (const direction of this.directions) {
			const session = direction.session;
			direction.session = null;
			session?.close();
		}
	}

	private send(pcm: Uint8Array): void {
		for (const direction of this.directions) {
			direction.session ??= this.opened(direction);
			direction.session.send(pcm);
			this.inputBytes += pcm.byteLength;
		}
		this.cancelClosing();
	}

	private opened(direction: Direction): LiveTranslation {
		const session: LiveTranslation = this.open(direction.target, this.instructions, {
			onAudio: (pcm) => this.hearAudio(direction, pcm),
			onText: (text) => this.hearText(direction, text),
			onClosed: (reason) => this.lose(direction, session, reason)
		});
		return session;
	}

	private hearAudio(direction: Direction, pcm: Uint8Array): void {
		this.outputBytes += pcm.byteLength;
		if (isSilent(pcm)) return;
		const key = this.keyOfOutput(direction);
		if (key !== null) this.listener.onAudio(key, direction.target, pcm);
	}

	private hearText(direction: Direction, text: string): void {
		const key = this.keyOfOutput(direction);
		if (key !== null) this.listener.onTranslation(key, direction.target, text);
	}

	private keyOfOutput(direction: Direction): string | null {
		const at = this.now();
		const burst = direction.burst;
		const key = burst !== null && at - burst.lastAt < burstGapMilliseconds ? burst.key : this.latestUtteranceFor(direction.target, at);
		if (key === null) return null;
		direction.burst = { key, lastAt: at };
		const utterance = this.heard.find((candidate) => candidate.key === key);
		if (utterance !== undefined) {
			utterance.lastOutputAt = at;
			utterance.target = direction.target;
		}
		return key;
	}

	private latestUtteranceFor(target: string, at: number): string | null {
		const candidates = this.heard.filter((utterance) => canHaveOutputBy(utterance, at) && (utterance.target === null || utterance.target === target));
		return candidates.at(-1)?.key ?? this.heard.at(-1)?.key ?? null;
	}

	private lose(direction: Direction, session: LiveTranslation, reason: string): void {
		if (direction.session !== session) return;
		direction.session = null;
		direction.burst = null;
		this.listener.onFailure(reason);
	}

	private padWithSilence(): void {
		this.stopPadding();
		const silence = new Uint8Array((inputBytesPerSecond * paddingChunkMilliseconds) / 1000);
		let chunksLeft = paddingSilenceMilliseconds / paddingChunkMilliseconds;
		this.paddingTimer = setInterval(() => {
			chunksLeft -= 1;
			if (chunksLeft >= 0) return this.send(silence);
			this.stopPadding();
			this.closeOnceDrained();
		}, paddingChunkMilliseconds);
	}

	private stopPadding(): void {
		if (this.paddingTimer !== null) clearInterval(this.paddingTimer);
		this.paddingTimer = null;
	}

	private cancelClosing(): void {
		if (this.idleTimer !== null) clearTimeout(this.idleTimer);
		this.idleTimer = null;
	}

	private closeOnceDrained(): void {
		this.cancelClosing();
		this.idleTimer = setTimeout(() => {
			if (this.now() - this.lastHeardOutputAt() < burstGapMilliseconds) return this.closeOnceDrained();
			this.closeSessions();
		}, drainCheckMilliseconds);
	}

	private lastHeardOutputAt(): number {
		return Math.max(0, ...this.heard.map((utterance) => utterance.lastOutputAt ?? 0));
	}
}

function canHaveOutputBy(utterance: HeardUtterance, at: number): boolean {
	return utterance.endedAt !== null || utterance.startedAt <= at - outputLagMilliseconds;
}

function isSilent(pcm: Uint8Array): boolean {
	const samples = new Int16Array(pcm.slice().buffer, 0, Math.floor(pcm.byteLength / 2));
	if (samples.length === 0) return true;
	let energy = 0;
	for (const sample of samples) energy += (sample / 32_768) ** 2;
	return Math.sqrt(energy / samples.length) < loudestSilence;
}
