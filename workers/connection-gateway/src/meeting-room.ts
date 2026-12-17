import { jsonResponse } from './company-connection';
import { geminiLiveTranslationOpener, liveTranslationOutputSampleRate, type LiveTranslationOpener } from './live-translation';
import { AppRefused, meetingAppAt, type MeetingApp, type TranslationAsked } from './meeting-app';
import { LiveInterpreter } from './meeting-live-interpreter';
import { labelOfNewVoice, labelsInOrder, relabelled, type HeardVoice } from './meeting-voices';
import {
	defaultRoomSettings,
	heardFrameOf,
	interpretedAudioFrameOf,
	roomSettingsOf,
	toRoomOf,
	type FromRoom,
	type HeardSegment,
	type HeardSpeech,
	type InterpretedAudio,
	type RoomSettings,
	type RoomUtterance
} from '../../../web/src/lib/meetings/meeting-room-protocol';

export const meetingMemberHeader = 'x-internkim-meeting-member';
export const meetingTokenHeader = 'x-internkim-meeting-token';

export const pauseBeforeInterpretingMilliseconds = 500;
const releasePollMilliseconds = 100;
const usageChargeMilliseconds = 30_000;
const settingsStorageKey = 'settings';
const utteranceStoragePrefix = 'utterance:';
const voiceStoragePrefix = 'voice:';
const earlierUtterancesForContext = 4;

type Attendant = { memberID: string; token: string };

export type RoomSocket = { send: (message: string | Uint8Array) => void };

export type RoomStorage = {
	get: (key: string) => Promise<unknown>;
	put: (key: string, value: unknown) => Promise<void>;
	delete: (key: string) => Promise<boolean>;
	list: (options: { prefix: string }) => Promise<Map<string, unknown>>;
};

export type MeetingRoomEnvironment = { INTERNKIM_APP_URL?: string; GEMINI_API_KEY?: string };

export function meetingAppOf(environment: MeetingRoomEnvironment): MeetingApp | null {
	const appURL = environment.INTERNKIM_APP_URL?.trim();
	return appURL ? meetingAppAt(appURL) : null;
}

export function liveTranslationOpenerOf(environment: MeetingRoomEnvironment): LiveTranslationOpener | null {
	const apiKey = environment.GEMINI_API_KEY?.trim();
	return apiKey ? geminiLiveTranslationOpener(apiKey) : null;
}

export class MeetingRoom {
	private readonly attendants = new Map<RoomSocket, Attendant>();
	private readonly speakingSockets = new Set<RoomSocket>();
	private readonly keysOfSpeech = new Map<RoomSocket, Map<number, string>>();
	private live: LiveInterpreter | null = null;
	private payer: Attendant | null = null;
	private usageTimer: ReturnType<typeof setInterval> | null = null;
	private meetingID = '';
	private settings: RoomSettings = defaultRoomSettings;
	private areSettingsChosen = false;
	private utterances: RoomUtterance[] = [];
	private voices: HeardVoice[] = [];
	private heldAudio: InterpretedAudio[] = [];
	private skippedKeys = new Set<string>();
	private pauseTimer: ReturnType<typeof setTimeout> | null = null;
	private isReleasing = false;
	private skips = 0;

	constructor(
		private readonly storage: RoomStorage,
		private readonly app: MeetingApp | null,
		private readonly openLiveTranslation: LiveTranslationOpener | null
	) {}

	async load(): Promise<void> {
		const chosen = roomSettingsOf(await this.storage.get(settingsStorageKey));
		this.areSettingsChosen = chosen !== null;
		this.settings = chosen ?? defaultRoomSettings;
		const utterances = [...(await this.storage.list({ prefix: utteranceStoragePrefix })).values()].flatMap(keptUtteranceOf);
		this.utterances = utterances.sort((first, second) => first.spokenAt.localeCompare(second.spokenAt));
		this.voices = [...(await this.storage.list({ prefix: voiceStoragePrefix })).values()].flatMap(keptVoiceOf);
	}

	enter(request: Request): Response {
		const memberID = request.headers.get(meetingMemberHeader);
		const token = request.headers.get(meetingTokenHeader);
		if (!memberID || !token) return jsonResponse({ error: 'this connection names no member' }, 401);
		this.meetingID = decodeURIComponent(new URL(request.url).pathname.split('/')[2] ?? '');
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
		this.tell(socket, { type: 'room', settings: this.settings, areSettingsChosen: this.areSettingsChosen, speakers: this.speakers(), utterances: this.utterances });
	}

	hear(socket: RoomSocket, data: string | ArrayBuffer): void {
		if (typeof data !== 'string') return this.takeFrame(socket, new Uint8Array(data));
		const message = toRoomOf(data);
		const attendant = this.attendants.get(socket);
		if (message === null || attendant === undefined) return;
		if (message.type === 'token') attendant.token = message.token;
		if (message.type === 'settings') this.keepSettings(message.settings);
		if (message.type === 'silent') this.dropSpeech(socket, message.sequence);
		if (message.type === 'skip') this.skip();
	}

	leave(socket: RoomSocket): void {
		this.attendants.delete(socket);
		this.dropUnfinishedSpeech(socket);
		if (this.attendants.size === 0) this.stopInterpreting();
	}

	private keepSettings(settings: RoomSettings): void {
		if (!settings.isTranscribing) this.skip();
		this.stopInterpreting();
		this.settings = settings;
		this.areSettingsChosen = true;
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

	private dropSpeech(socket: RoomSocket, sequence: number): void {
		const key = this.keysOfSpeech.get(socket)?.get(sequence);
		this.keysOfSpeech.get(socket)?.delete(sequence);
		if (key !== undefined) this.forget(key);
		this.stopSpeaking(socket);
	}

	private dropUnfinishedSpeech(socket: RoomSocket): void {
		for (const key of this.keysOfSpeech.get(socket)?.values() ?? []) this.forget(key);
		this.keysOfSpeech.delete(socket);
		this.stopSpeaking(socket);
	}

	private takeFrame(socket: RoomSocket, frame: Uint8Array): void {
		const heard = heardFrameOf(frame);
		if (heard === null || !this.attendants.has(socket) || !this.settings.isTranscribing) return;
		if (heard.kind === 'speech') this.takeSpeech(socket, heard.speech);
		else this.takeSegment(socket, heard.segment);
	}

	private takeSpeech(socket: RoomSocket, speech: HeardSpeech): void {
		const key = this.keyOfSpeech(socket, speech.sequence);
		this.startSpeaking(socket);
		this.interpreter(socket)?.speak(key, speech.pcm);
	}

	private takeSegment(socket: RoomSocket, segment: HeardSegment): void {
		const attendant = this.attendants.get(socket);
		if (attendant === undefined) return;
		const key = this.keyOfSpeech(socket, segment.sequence);
		this.keysOfSpeech.get(socket)?.delete(segment.sequence);
		this.update(key, { speakerLabel: this.rememberVoice(key, segment), spokenAt: segment.spokenAt });
		this.live?.endSpeech(key);
		void this.transcribe(socket, attendant, key, segment.wav);
		this.stopSpeaking(socket);
	}

	private keyOfSpeech(socket: RoomSocket, sequence: number): string {
		const keys = this.keysOfSpeech.get(socket) ?? new Map<number, string>();
		this.keysOfSpeech.set(socket, keys);
		const known = keys.get(sequence);
		if (known !== undefined) return known;
		const key = crypto.randomUUID();
		keys.set(sequence, key);
		this.keep({ key, speakerLabel: '', language: '', spokenAt: new Date().toISOString(), text: '', translation: '', conversions: [], isFinal: false });
		return key;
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

	private async transcribe(socket: RoomSocket, attendant: Attendant, key: string, wav: Uint8Array): Promise<void> {
		const app = this.app;
		if (app === null) return this.giveUp(socket, key, 'this gateway knows no web app to transcribe with');
		try {
			const heard = await app.transcribe(attendant.token, wav);
			if (heard.text === '') return this.forget(key);
			this.update(key, { text: heard.text });
			await this.translate(app, attendant, key, heard.text);
			this.update(key, { isFinal: true });
		} catch (failure) {
			if (!(failure instanceof AppRefused)) throw failure;
			this.giveUp(socket, key, failure.message);
		}
	}

	private async translate(app: MeetingApp, attendant: Attendant, key: string, text: string): Promise<void> {
		const [first, second] = this.settings.languages;
		const sentences: string[] = [];
		await app.translate(attendant.token, this.translationAskedFor(text, key), (translated) => {
			if ('into' in translated) return this.update(key, { language: translated.into === first ? second : first });
			sentences.push(translated.sentence);
			const before = this.utterances.find((utterance) => utterance.key === key)?.conversions ?? [];
			this.update(key, { translation: sentences.join(' '), conversions: [...before, ...translated.conversions] });
		});
	}

	private translationAskedFor(text: string, key: string): TranslationAsked {
		return {
			text,
			between: this.settings.languages,
			tone: this.settings.tone,
			exchangeRate: pinnedRateOf(this.settings.exchangeRate),
			earlier: this.utterances
				.filter((utterance) => utterance.key !== key && utterance.text !== '')
				.slice(-earlierUtterancesForContext)
				.map((utterance) => utterance.text)
		};
	}

	private giveUp(socket: RoomSocket, key: string, reason: string): void {
		this.tell(socket, { type: 'refused', reason });
		const utterance = this.utterances.find((kept) => kept.key === key);
		if (utterance?.text === '') return this.forget(key);
		this.update(key, { isFinal: true });
	}

	private forget(key: string): void {
		this.utterances = this.utterances.filter((utterance) => utterance.key !== key);
		this.live?.forget(key);
		void this.storage.delete(utteranceStoragePrefix + key);
		this.broadcast({ type: 'forgotten', utteranceKey: key });
	}

	private interpreter(socket: RoomSocket): LiveInterpreter | null {
		if (this.settings.mode === 'off' || this.openLiveTranslation === null) return null;
		this.payer = this.attendants.get(socket) ?? this.payer;
		this.live ??= this.startInterpreting(this.openLiveTranslation);
		return this.live;
	}

	private startInterpreting(open: LiveTranslationOpener): LiveInterpreter {
		this.usageTimer = setInterval(() => void this.chargeForInterpretation(), usageChargeMilliseconds);
		return new LiveInterpreter(open, this.settings.languages, interpreterInstructionsOf(this.settings), {
			onAudio: (key, target, pcm) => this.hearInterpretedAudio({ utteranceKey: key, language: target, sampleRate: liveTranslationOutputSampleRate, pcm }),
			onFailure: (reason) => this.broadcast({ type: 'refused', reason })
		});
	}

	private stopInterpreting(): void {
		if (this.usageTimer !== null) clearInterval(this.usageTimer);
		this.usageTimer = null;
		void this.chargeForInterpretation();
		this.live?.close();
		this.live = null;
	}

	private async chargeForInterpretation(): Promise<void> {
		const usage = this.live?.takeMeteredUsage();
		const payer = this.payer;
		if (usage === undefined || payer === null || this.app === null || usage.inputSeconds + usage.outputSeconds === 0) return;
		await this.app.chargeInterpretation(payer.token, this.meetingID, usage).catch((failure: unknown) => {
			if (!(failure instanceof AppRefused)) throw failure;
			this.broadcast({ type: 'refused', reason: failure.message });
			if (failure.status === 402) this.stopInterpreting();
		});
	}

	private hearInterpretedAudio(audio: InterpretedAudio): void {
		if (this.skippedKeys.has(audio.utteranceKey)) return;
		if (this.settings.mode === 'simultaneous') return this.broadcastFrame(interpretedAudioFrameOf(audio));
		this.heldAudio = [...this.heldAudio, audio];
		if (this.pauseTimer === null) this.awaitThePause();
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
		if (this.speakingSockets.size > 0 || this.isReleasing || this.settings.mode !== 'consecutive') return;
		this.pauseTimer = setTimeout(() => void this.releaseHeldAudio(), pauseBeforeInterpretingMilliseconds);
	}

	private clearPauseTimer(): void {
		if (this.pauseTimer !== null) clearTimeout(this.pauseTimer);
		this.pauseTimer = null;
	}

	private async releaseHeldAudio(): Promise<void> {
		this.pauseTimer = null;
		if (this.heldAudio.length === 0 && this.isInterpreterIdle()) return;
		const skipsBefore = this.skips;
		this.isReleasing = true;
		this.broadcast({ type: 'interpreting', isInterpreting: true });
		try {
			while (this.speakingSockets.size === 0 && this.skips === skipsBefore) {
				this.flushHeldAudio();
				if (this.isInterpreterIdle()) break;
				await new Promise((resolve) => setTimeout(resolve, releasePollMilliseconds));
			}
		} finally {
			this.isReleasing = false;
			this.broadcast({ type: 'interpreting', isInterpreting: false });
		}
	}

	private flushHeldAudio(): void {
		const audio = this.heldAudio;
		this.heldAudio = [];
		for (const part of audio) this.broadcastFrame(interpretedAudioFrameOf(part));
	}

	private isInterpreterIdle(): boolean {
		return this.heldAudio.length === 0 && (this.live === null || this.live.isIdle());
	}

	private skip(): void {
		this.skips += 1;
		this.clearPauseTimer();
		this.heldAudio = [];
		this.skippedKeys = new Set(this.utterances.map((utterance) => utterance.key));
		this.broadcast({ type: 'skipped' });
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

const registerOfTone: Record<RoomSettings['tone'], string> = {
	professional: 'Speak in a polite, professional register.',
	casual: 'Speak in a relaxed, everyday register.'
};

const numberWordsOfLanguage: Record<string, string> = {
	ko: 'Korean counts large numbers in units of 만, which is 10,000, and 억, which is 100,000,000.'
};

export function interpreterInstructionsOf(settings: RoomSettings): string {
	const numberWords = settings.languages.flatMap((language) => numberWordsOfLanguage[language] ?? []);
	return [registerOfTone[settings.tone], ...numberWords, conversionOf(settings.exchangeRate)].filter((sentence) => sentence !== '').join(' ');
}

function conversionOf(rate: RoomSettings['exchangeRate']): string {
	if (rate === null) return '';
	return `Whenever the speaker names an amount of money in ${rate.base} or ${rate.quote}, say the amount as spoken and then, in parentheses, about how much it is in the other of the two. The rate is fixed: 1 ${rate.base} is ${rate.rate} ${rate.quote}.`;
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
		this.room = new MeetingRoom(state.storage, meetingAppOf(environment), liveTranslationOpenerOf(environment));
		void state.blockConcurrencyWhile(() => this.room.load());
	}

	fetch(request: Request): Response {
		if (request.headers.get('Upgrade') !== 'websocket') return jsonResponse({ error: 'a meeting room speaks websocket' }, 426);
		return this.room.enter(request);
	}
}
