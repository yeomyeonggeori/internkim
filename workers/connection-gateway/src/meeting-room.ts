import { jsonResponse } from './company-connection';
import { AppRefused, meetingAppAt, type MeetingApp, type Speech, type TranslationAsked } from './meeting-app';
import { labelOfNewVoice, labelsInOrder, relabelled, type HeardVoice } from './meeting-voices';
import {
	defaultRoomSettings,
	roomSettingsOf,
	segmentOfFrame,
	spokenSentenceFrameOf,
	toRoomOf,
	type FromRoom,
	type HeardSegment,
	type RoomSettings,
	type RoomUtterance
} from '../../../web/src/lib/meetings/meeting-room-protocol';

export const meetingMemberHeader = 'x-internkim-meeting-member';
export const meetingTokenHeader = 'x-internkim-meeting-token';

export const pauseBeforeInterpretingMilliseconds = 700;
const earlierUtterancesForContext = 4;
const settingsStorageKey = 'settings';
const utteranceStoragePrefix = 'utterance:';
const voiceStoragePrefix = 'voice:';

type Attendant = { memberID: string; token: string };

export type RoomSocket = { send: (message: string | Uint8Array) => void };

export type RoomStorage = {
	get: (key: string) => Promise<unknown>;
	put: (key: string, value: unknown) => Promise<void>;
	delete: (key: string) => Promise<boolean>;
	list: (options: { prefix: string }) => Promise<Map<string, unknown>>;
};

export type MeetingRoomEnvironment = { INTERNKIM_APP_URL?: string };

export function meetingAppOf(environment: MeetingRoomEnvironment): MeetingApp | null {
	const appURL = environment.INTERNKIM_APP_URL?.trim();
	return appURL ? meetingAppAt(appURL) : null;
}

export class MeetingRoom {
	private readonly attendants = new Map<RoomSocket, Attendant>();
	private readonly speakingSockets = new Set<RoomSocket>();
	private readonly speechesOfUtterance = new Map<string, Promise<Promise<Speech | null>[]>>();
	private settings: RoomSettings = defaultRoomSettings;
	private utterances: RoomUtterance[] = [];
	private voices: HeardVoice[] = [];
	private waitingTurn: string[] = [];
	private pauseTimer: ReturnType<typeof setTimeout> | null = null;
	private interpreting: Promise<void> = Promise.resolve();
	private skippedTurns = 0;

	constructor(
		private readonly storage: RoomStorage,
		private readonly app: MeetingApp | null
	) {}

	async load(): Promise<void> {
		this.settings = roomSettingsOf(await this.storage.get(settingsStorageKey)) ?? defaultRoomSettings;
		const utterances = [...(await this.storage.list({ prefix: utteranceStoragePrefix })).values()].flatMap(keptUtteranceOf);
		this.utterances = utterances.sort((first, second) => first.spokenAt.localeCompare(second.spokenAt));
		this.voices = [...(await this.storage.list({ prefix: voiceStoragePrefix })).values()].flatMap(keptVoiceOf);
	}

	enter(request: Request): Response {
		const memberID = request.headers.get(meetingMemberHeader);
		const token = request.headers.get(meetingTokenHeader);
		if (!memberID || !token) return jsonResponse({ error: 'this connection names no member' }, 401);
		const pair = new WebSocketPair();
		const [client, server] = [pair[0], pair[1]];
		server.accept();
		server.binaryType = 'arraybuffer';
		server.addEventListener('message', (event) => this.hear(server, event.data));
		server.addEventListener('close', () => this.leave(server));
		server.addEventListener('error', () => this.leave(server));
		this.admit(server, { memberID, token });
		const spoken = request.headers.get('Sec-WebSocket-Protocol')?.split(',')[0]?.trim();
		return new Response(null, { status: 101, webSocket: client, headers: spoken ? { 'Sec-WebSocket-Protocol': spoken } : undefined });
	}

	admit(socket: RoomSocket, attendant: Attendant): void {
		this.attendants.set(socket, attendant);
		this.tell(socket, { type: 'room', settings: this.settings, speakers: this.speakers(), utterances: this.utterances });
	}

	hear(socket: RoomSocket, data: string | ArrayBuffer): void {
		if (typeof data !== 'string') return this.takeSegment(socket, segmentOfFrame(new Uint8Array(data)));
		const message = toRoomOf(data);
		const attendant = this.attendants.get(socket);
		if (message === null || attendant === undefined) return;
		if (message.type === 'token') attendant.token = message.token;
		if (message.type === 'settings') this.keepSettings(message.settings);
		if (message.type === 'speaking') this.startSpeaking(socket);
		if (message.type === 'silent') this.stopSpeaking(socket);
		if (message.type === 'skip') this.skip();
	}

	leave(socket: RoomSocket): void {
		this.attendants.delete(socket);
		this.stopSpeaking(socket);
	}

	private keepSettings(settings: RoomSettings): void {
		if (!settings.isTranscribing) this.skip();
		this.settings = settings;
		void this.storage.put(settingsStorageKey, settings);
		this.broadcast({ type: 'settings', settings });
	}

	private startSpeaking(socket: RoomSocket): void {
		this.speakingSockets.add(socket);
		this.clearPauseTimer();
	}

	private stopSpeaking(socket: RoomSocket): void {
		this.speakingSockets.delete(socket);
		this.awaitThePause();
	}

	private takeSegment(socket: RoomSocket, segment: HeardSegment | null): void {
		const attendant = this.attendants.get(socket);
		if (segment === null || attendant === undefined || !this.settings.isTranscribing) return;
		const key = crypto.randomUUID();
		const label = this.rememberVoice(key, segment);
		this.keep({ key, speakerLabel: label, language: '', spokenAt: segment.spokenAt, text: '', translation: '', conversions: [], isFinal: false });
		this.speechesOfUtterance.set(key, this.understand(socket, attendant, key, segment.wav));
		this.waitingTurn.push(key);
		this.stopSpeaking(socket);
	}

	private rememberVoice(key: string, segment: HeardSegment): string {
		const speakersBefore = labelsInOrder(this.voices).join();
		const voice: HeardVoice = { key, print: segment.voicePrint, seconds: segment.seconds, label: labelOfNewVoice(this.voices, segment.voicePrint, segment.seconds) };
		this.voices = [...this.voices, voice];
		void this.storage.put(voiceStoragePrefix + key, voice);
		this.applyRelabelling(relabelled(this.voices));
		if (labelsInOrder(this.voices).join() !== speakersBefore) this.broadcast({ type: 'speakers', speakers: this.speakers() });
		return this.voices.find((heard) => heard.key === key)?.label ?? voice.label;
	}

	private applyRelabelling(changed: Map<string, string>): void {
		if (changed.size === 0) return;
		this.voices = this.voices.map((voice) => {
			const label = changed.get(voice.key);
			if (label === undefined) return voice;
			const relabelledVoice = { ...voice, label };
			void this.storage.put(voiceStoragePrefix + voice.key, relabelledVoice);
			return relabelledVoice;
		});
		for (const [key, label] of changed) this.update(key, { speakerLabel: label });
	}

	private speakers(): { label: string }[] {
		return labelsInOrder(this.voices).map((label) => ({ label }));
	}

	private async understand(socket: RoomSocket, attendant: Attendant, key: string, wav: Uint8Array): Promise<Promise<Speech | null>[]> {
		const app = this.app;
		if (app === null) return this.giveUp(socket, key, 'this gateway knows no web app to transcribe with');
		try {
			const heard = await app.transcribe(attendant.token, wav);
			if (heard.text === '') return this.forget(key);
			const language = this.settings.languages.find((known) => known === heard.language) ?? '';
			this.update(key, { text: heard.text, language });
			if (this.settings.mode !== 'consecutive') return this.finish(key, []);
			return this.finish(key, await this.translate(app, attendant, key, heard.text, language));
		} catch (failure) {
			if (!(failure instanceof AppRefused)) throw failure;
			return this.giveUp(socket, key, failure.message);
		}
	}

	private async translate(app: MeetingApp, attendant: Attendant, key: string, text: string, language: string): Promise<Promise<Speech | null>[]> {
		const [first, second] = this.settings.languages;
		const sentences: string[] = [];
		const speeches: Promise<Speech | null>[] = [];
		await app.translate(attendant.token, this.translationAskedFor(text, language, key), (translated) => {
			if ('into' in translated) return this.update(key, { language: translated.into === first ? second : first });
			sentences.push(translated.sentence);
			speeches.push(app.speak(attendant.token, translated.sentence).catch(() => null));
			const before = this.utterances.find((utterance) => utterance.key === key)?.conversions ?? [];
			this.update(key, { translation: sentences.join(' '), conversions: [...before, ...translated.conversions] });
		});
		return speeches;
	}

	private translationAskedFor(text: string, language: string, key: string): TranslationAsked {
		return {
			text,
			...(language === '' ? {} : { from: language }),
			between: this.settings.languages,
			tone: this.settings.tone,
			exchangeRate: pinnedRateOf(this.settings.exchangeRate),
			earlier: this.utterances
				.filter((utterance) => utterance.key !== key && utterance.text !== '')
				.slice(-earlierUtterancesForContext)
				.map((utterance) => utterance.text)
		};
	}

	private finish(key: string, speeches: Promise<Speech | null>[]): Promise<Speech | null>[] {
		this.update(key, { isFinal: true });
		return speeches;
	}

	private giveUp(socket: RoomSocket, key: string, reason: string): Promise<Speech | null>[] {
		this.tell(socket, { type: 'refused', reason });
		const utterance = this.utterances.find((kept) => kept.key === key);
		if (utterance?.text === '') return this.forget(key);
		return this.finish(key, []);
	}

	private forget(key: string): Promise<Speech | null>[] {
		this.utterances = this.utterances.filter((utterance) => utterance.key !== key);
		void this.storage.delete(utteranceStoragePrefix + key);
		this.broadcast({ type: 'forgotten', utteranceKey: key });
		return [];
	}

	private keep(utterance: RoomUtterance): void {
		this.utterances = [...this.utterances, utterance];
		this.store(utterance);
	}

	private update(key: string, change: Partial<RoomUtterance>): void {
		const before = this.utterances.find((utterance) => utterance.key === key);
		if (before === undefined) return;
		const after = { ...before, ...change };
		this.utterances = this.utterances.map((utterance) => (utterance.key === key ? after : utterance));
		this.store(after);
	}

	private store(utterance: RoomUtterance): void {
		void this.storage.put(utteranceStoragePrefix + utterance.key, utterance);
		this.broadcast({ type: 'utterance', utterance });
	}

	private awaitThePause(): void {
		this.clearPauseTimer();
		if (this.speakingSockets.size > 0 || this.waitingTurn.length === 0) return;
		this.pauseTimer = setTimeout(() => this.interpretTheTurn(), pauseBeforeInterpretingMilliseconds);
	}

	private clearPauseTimer(): void {
		if (this.pauseTimer !== null) clearTimeout(this.pauseTimer);
		this.pauseTimer = null;
	}

	private interpretTheTurn(): void {
		this.pauseTimer = null;
		const turn = this.waitingTurn;
		this.waitingTurn = [];
		if (this.settings.mode !== 'consecutive') return;
		const skippedBefore = this.skippedTurns;
		this.interpreting = this.interpreting.then(() => this.speakTheTurn(turn, skippedBefore));
	}

	private async speakTheTurn(turn: string[], skippedBefore: number): Promise<void> {
		if (this.skippedTurns !== skippedBefore) return;
		this.broadcast({ type: 'interpreting', isInterpreting: true });
		try {
			for (const key of turn) {
				const speeches = (await this.speechesOfUtterance.get(key)) ?? [];
				this.speechesOfUtterance.delete(key);
				for (const [sentenceIndex, speech] of speeches.entries()) {
					const spoken = await speech;
					if (this.skippedTurns !== skippedBefore) return;
					if (spoken !== null) this.broadcastFrame(spokenSentenceFrameOf({ utteranceKey: key, sentenceIndex, ...spoken }));
				}
			}
		} finally {
			this.broadcast({ type: 'interpreting', isInterpreting: false });
		}
	}

	private skip(): void {
		this.dropTheWaitingTurn();
		this.broadcast({ type: 'skipped' });
	}

	private dropTheWaitingTurn(): void {
		this.skippedTurns += 1;
		this.clearPauseTimer();
		for (const key of this.waitingTurn) this.speechesOfUtterance.delete(key);
		this.waitingTurn = [];
	}

	private tell(socket: RoomSocket, message: FromRoom): void {
		this.deliver(socket, JSON.stringify(message));
	}

	private deliver(socket: RoomSocket, message: string | Uint8Array): void {
		try {
			socket.send(message);
		} catch (closed) {
			if (!(closed instanceof TypeError)) throw closed;
			this.leave(socket);
		}
	}

	private broadcast(message: FromRoom): void {
		for (const socket of [...this.attendants.keys()]) this.tell(socket, message);
	}

	private broadcastFrame(frame: Uint8Array): void {
		for (const socket of [...this.attendants.keys()]) this.deliver(socket, frame);
	}
}

function pinnedRateOf(exchangeRate: RoomSettings['exchangeRate']): TranslationAsked['exchangeRate'] {
	return exchangeRate === null ? null : { base: exchangeRate.base, quote: exchangeRate.quote, rate: exchangeRate.rate };
}

function keptUtteranceOf(value: unknown): RoomUtterance[] {
	if (!isRecord(value)) return [];
	const { key, speakerLabel, language, spokenAt, text, translation, conversions, isFinal } = value;
	if (typeof key !== 'string' || typeof speakerLabel !== 'string' || typeof language !== 'string' || typeof spokenAt !== 'string') return [];
	if (typeof text !== 'string' || typeof translation !== 'string' || typeof isFinal !== 'boolean' || !Array.isArray(conversions)) return [];
	const keptConversions = conversions.flatMap((conversion: unknown) =>
		isRecord(conversion) && typeof conversion.original === 'string' && typeof conversion.converted === 'string'
			? [{ original: conversion.original, converted: conversion.converted }]
			: []
	);
	return [{ key, speakerLabel, language, spokenAt, text, translation, conversions: keptConversions, isFinal }];
}

function keptVoiceOf(value: unknown): HeardVoice[] {
	if (!isRecord(value)) return [];
	const { key, print, seconds, label } = value;
	if (typeof key !== 'string' || typeof seconds !== 'number' || typeof label !== 'string' || !Array.isArray(print)) return [];
	return [{ key, seconds, label, print: print.filter((component: unknown) => typeof component === 'number') }];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class MeetingRoomObject {
	private readonly room: MeetingRoom;

	constructor(state: DurableObjectState, environment: MeetingRoomEnvironment) {
		this.room = new MeetingRoom(state.storage, meetingAppOf(environment));
		void state.blockConcurrencyWhile(() => this.room.load());
	}

	fetch(request: Request): Response {
		if (request.headers.get('Upgrade') !== 'websocket') return jsonResponse({ error: 'a meeting room speaks websocket' }, 426);
		return this.room.enter(request);
	}
}
