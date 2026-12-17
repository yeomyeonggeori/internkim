import { gatewayURL } from '$lib/supabase';
import { tokenProtocol } from '$lib/host-bridge';
import { memberAccessToken } from '$lib/public-api-call';
import { loadCurrencyCatalogue, interimCurrencyCatalogue, type CurrencyCatalogueEntry } from '$lib/currency/currency-catalogue';
import {
	isInterpretationLanguage,
	type AgentActivity,
	type ExchangeRateSnapshot,
	type InterpretationLanguage,
	type InterpretationSettings,
	type Interpreter,
	type Speaker,
	type Utterance
} from '$lib/interpretation/interpretation';
import { SpeechPlayback } from '$lib/interpretation/speech-playback.svelte';
import { VoiceCapture, type CapturedSegment } from '$lib/interpretation/voice/voice-capture';
import {
	defaultRoomSettings,
	interpretedAudioOfFrame,
	segmentFrameOf,
	speechFrameOf,
	type FromRoom,
	type RoomSettings,
	type RoomUtterance,
	type ToRoom
} from './meeting-room-protocol';

export type MeetingRoomPhase = 'idle' | 'starting' | 'live' | 'reconnecting' | 'ended';

export type MeetingRoomOptions = { modeWhenUnchosen?: InterpretationSettings['mode']; listeningLanguage?: string };

export type MeetingRoomNotice = { kind: 'refused'; reason: string } | { kind: 'microphone' } | { kind: 'unreachable' };

const tokenRefreshMilliseconds = 4 * 60_000;
const reconnectMilliseconds = 2_000;

export class MeetingRoomInterpreter implements Interpreter {
	phase = $state<MeetingRoomPhase>('idle');
	settings = $state<InterpretationSettings>(settingsOfRoom(defaultRoomSettings));
	utterances = $state<Utterance[]>([]);
	speakers = $state<Speaker[]>([]);
	currencies = $state<CurrencyCatalogueEntry[]>(interimCurrencyCatalogue);
	isHearing = $state(false);

	private isInterpreting = $state(false);
	private socket: WebSocket | null = null;
	private capture: VoiceCapture | null = null;
	private tokenTimer: ReturnType<typeof setInterval> | null = null;

	private readonly playback: SpeechPlayback;

	private isMicrophoneOn = true;

	constructor(
		private readonly meetingID: string,
		private readonly notify: (notice: MeetingRoomNotice) => void,
		private readonly options: MeetingRoomOptions = {}
	) {
		this.playback = new SpeechPlayback();
	}

	get activity(): AgentActivity {
		if (this.playback.speakingKey !== null) return 'speaking';
		if (!this.settings.isTranscribing) return 'resting';
		return this.isInterpreting ? 'translating' : 'listening';
	}

	get speakingKey(): string | null {
		return this.playback.speakingKey;
	}

	async start(): Promise<void> {
		if (this.phase !== 'idle') return;
		this.phase = 'starting';
		await this.playback.open();
		void loadCurrencyCatalogue().then((currencies) => (this.currencies = currencies)).catch(console.warn);
		await this.connect();
		try {
			this.capture = await VoiceCapture.start({
				onSpeech: (sequence, pcm) => this.sendSpeech(sequence, pcm),
				onSilent: (sequence) => this.silent(sequence),
				onSegment: (segment) => this.sendSegment(segment)
			});
			if (!this.isListening()) await this.capture.pause();
		} catch (failure) {
			console.warn('the microphone did not open', failure);
			this.notify({ kind: 'microphone' });
		}
	}

	end(): void {
		this.phase = 'ended';
		if (this.tokenTimer !== null) clearInterval(this.tokenTimer);
		void this.capture?.stop();
		this.capture = null;
		this.playback.close();
		this.socket?.close(1000, 'the meeting ended here');
		this.socket = null;
	}

	skip(): void {
		this.playback.stop();
		this.send({ type: 'skip' });
	}

	replay(utteranceKey: string, language: InterpretationLanguage): void {
		const utterance = this.utterances.find((candidate) => candidate.key === utteranceKey);
		if (utterance === undefined || utterance.language === language) return;
		this.playback.replay(utteranceKey);
	}

	applySettings(settings: InterpretationSettings): void {
		this.keepSettings(settings);
		this.send({ type: 'settings', settings: roomSettingsOf(settings) });
	}

	async loadExchangeRate(base: string, quote: string): Promise<ExchangeRateSnapshot> {
		const query = new URLSearchParams({ amount: '1', from: base, to: quote });
		const answer = await fetch(`/api/currencies/conversion?${query}`);
		if (!answer.ok) throw new Error(`the exchange rate from ${base} to ${quote} answered ${answer.status}`);
		const converted: unknown = await answer.json();
		const rate = typeof converted === 'object' && converted !== null && 'rate' in converted ? converted.rate : null;
		if (typeof rate !== 'number') throw new Error(`the exchange rate from ${base} to ${quote} carried no rate`);
		return { base, quote, rate, asOf: new Date() };
	}

	private async connect(): Promise<void> {
		const address = gatewayURL();
		if (!address) {
			this.notify({ kind: 'unreachable' });
			return;
		}
		const url = new URL(`/meeting/${encodeURIComponent(this.meetingID)}/room`, address);
		url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
		const socket = new WebSocket(url, [tokenProtocol + (await memberAccessToken())]);
		socket.binaryType = 'arraybuffer';
		socket.onmessage = (event) => this.hear(event.data);
		socket.onopen = () => {
			this.phase = 'live';
			this.keepTokenFresh();
		};
		socket.onclose = () => this.lose(socket);
		this.socket = socket;
	}

	private lose(socket: WebSocket): void {
		if (this.socket !== socket || this.phase === 'ended') return;
		this.socket = null;
		this.isInterpreting = false;
		this.phase = 'reconnecting';
		setTimeout(() => {
			if (this.phase === 'reconnecting') void this.connect().catch(() => this.notify({ kind: 'unreachable' }));
		}, reconnectMilliseconds);
	}

	private keepTokenFresh(): void {
		if (this.tokenTimer !== null) clearInterval(this.tokenTimer);
		this.tokenTimer = setInterval(() => {
			void memberAccessToken().then((token) => this.send({ type: 'token', token }));
		}, tokenRefreshMilliseconds);
	}

	private silent(sequence: number): void {
		this.isHearing = false;
		this.send({ type: 'silent', sequence });
	}

	private sendSpeech(sequence: number, pcm: Uint8Array): void {
		if (!this.isListening()) return;
		this.isHearing = true;
		this.sendFrame(speechFrameOf({ sequence, pcm }));
	}

	private sendSegment(segment: CapturedSegment): void {
		this.isHearing = false;
		if (!this.isListening()) return;
		this.sendFrame(segmentFrameOf({ ...segment, spokenAt: segment.spokenAt.toISOString() }));
	}

	private sendFrame(frame: Uint8Array): void {
		if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame);
	}

	private send(message: ToRoom): void {
		if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
	}

	private hear(data: unknown): void {
		if (data instanceof ArrayBuffer) return this.hearSpeech(new Uint8Array(data));
		if (typeof data !== 'string') return;
		this.take(JSON.parse(data));
	}

	private hearSpeech(frame: Uint8Array): void {
		const audio = interpretedAudioOfFrame(frame);
		if (audio === null || !this.isMeantForThisListener(audio.language)) return;
		this.playback.enqueue(audio.utteranceKey, audio.sampleRate, audio.pcm);
	}

	private isMeantForThisListener(language: string): boolean {
		const listening = this.options.listeningLanguage;
		if (listening === undefined || !this.settings.languages.some((known) => known === listening)) return true;
		return language === listening;
	}

	private take(message: FromRoom): void {
		if (message.type === 'room') {
			this.keepSettings(settingsOfRoom(message.settings));
			const mode = this.options.modeWhenUnchosen;
			if (!message.areSettingsChosen && mode !== undefined) this.applySettings({ ...this.settings, mode });
			this.speakers = message.speakers.map(speakerOf);
			this.utterances = message.utterances.map(utteranceOf);
		}
		if (message.type === 'settings') this.keepSettings(settingsOfRoom(message.settings));
		if (message.type === 'speakers') this.speakers = message.speakers.map(speakerOf);
		if (message.type === 'utterance') this.keep(utteranceOf(message.utterance));
		if (message.type === 'forgotten') this.utterances = this.utterances.filter((utterance) => utterance.key !== message.utteranceKey);
		if (message.type === 'interpreting') this.isInterpreting = message.isInterpreting;
		if (message.type === 'skipped') this.playback.stop();
		if (message.type === 'refused') this.notify({ kind: 'refused', reason: message.reason });
	}

	private keepSettings(settings: InterpretationSettings): void {
		this.settings = settings;
		if (settings.isTranscribing) return this.listenIfTranscribing();
		this.isHearing = false;
		this.playback.stop();
		void this.capture?.pause();
	}

	setMicrophone(isOn: boolean): void {
		this.isMicrophoneOn = isOn;
		if (isOn) return this.listenIfTranscribing();
		this.isHearing = false;
		void this.capture?.pause();
	}

	private isListening(): boolean {
		return this.settings.isTranscribing && this.isMicrophoneOn;
	}

	private listenIfTranscribing(): void {
		if (this.isListening()) void this.capture?.resume();
	}

	private keep(utterance: Utterance): void {
		const isKnown = this.utterances.some((kept) => kept.key === utterance.key);
		this.utterances = isKnown
			? this.utterances.map((kept) => (kept.key === utterance.key ? utterance : kept))
			: [...this.utterances, utterance];
	}
}

function speakerOf({ label }: { label: string }): Speaker {
	return { label, guess: null, confirmedName: null };
}

function utteranceOf(utterance: RoomUtterance): Utterance {
	return { ...utterance, spokenAt: new Date(utterance.spokenAt) };
}

function languageOrDefault(language: string, fallback: InterpretationLanguage): InterpretationLanguage {
	return isInterpretationLanguage(language) ? language : fallback;
}

function settingsOfRoom(settings: RoomSettings): InterpretationSettings {
	const [first, second] = settings.languages;
	return {
		isTranscribing: settings.isTranscribing,
		mode: settings.mode,
		languages: [languageOrDefault(first, 'ko'), languageOrDefault(second, 'en')],
		tone: settings.tone,
		exchangeRate: settings.exchangeRate === null ? null : { ...settings.exchangeRate, asOf: new Date(settings.exchangeRate.asOf) }
	};
}

function roomSettingsOf(settings: InterpretationSettings): RoomSettings {
	return {
		isTranscribing: settings.isTranscribing,
		mode: settings.mode,
		languages: settings.languages,
		tone: settings.tone,
		exchangeRate: settings.exchangeRate === null ? null : { ...settings.exchangeRate, asOf: settings.exchangeRate.asOf.toISOString() }
	};
}
