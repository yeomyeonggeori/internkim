import { base64Of, bytesOfBase64 } from './base64';

export const liveTranslationModel = 'gemini-4-live-translate';
export const liveTranslationOutputSampleRate = 24_000;

const liveEndpoint = 'https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const inputMimeType = 'audio/pcm;rate=16000';

export type LiveTranslationListener = {
	onAudio: (pcm: Uint8Array) => void;
	onText: (text: string) => void;
	onClosed: (reason: string) => void;
};

export type LiveTranslation = { send: (pcm: Uint8Array) => void; close: () => void };

export type LiveTranslationOpener = (target: string, instructions: string, listener: LiveTranslationListener) => LiveTranslation;

export function geminiLiveTranslationOpener(apiKey: string): LiveTranslationOpener {
	return (target, instructions, listener) => new GeminiLiveTranslation(apiKey, target, instructions, listener);
}

class GeminiLiveTranslation implements LiveTranslation {
	private socket: WebSocket | null = null;
	private waiting: string[] = [];
	private isReady = false;
	private isClosed = false;

	constructor(
		apiKey: string,
		private readonly target: string,
		private readonly instructions: string,
		private readonly listener: LiveTranslationListener
	) {
		void this.connect(apiKey).catch((failure: unknown) => this.end(`the live translation did not connect: ${String(failure)}`));
	}

	send(pcm: Uint8Array): void {
		const message = JSON.stringify({ realtimeInput: { audio: { data: base64Of(pcm), mimeType: inputMimeType } } });
		if (this.isReady && this.socket !== null) this.socket.send(message);
		else if (!this.isClosed) this.waiting.push(message);
	}

	close(): void {
		this.end('closed by the meeting room');
	}

	private async connect(apiKey: string): Promise<void> {
		const answer = await fetch(`${liveEndpoint}?key=${encodeURIComponent(apiKey)}`, { headers: { Upgrade: 'websocket' } });
		const socket = answer.webSocket;
		if (socket === null) throw new Error(`Gemini answered ${answer.status} instead of a websocket`);
		socket.accept();
		this.socket = socket;
		socket.addEventListener('message', (event) => this.hear(event.data));
		socket.addEventListener('close', (event) => this.end(`Gemini closed the session: ${event.code} ${event.reason}`));
		socket.send(JSON.stringify({ setup: this.setup() }));
	}

	private setup() {
		return {
			model: `models/${liveTranslationModel}`,
			systemInstruction: { parts: [{ text: this.instructions }] },
			outputAudioTranscription: {},
			generationConfig: {
				responseModalities: ['AUDIO'],
				translationConfig: { targetLanguageCode: this.target, echoTargetLanguage: false }
			}
		};
	}

	private hear(data: string | ArrayBuffer): void {
		const message = parsedRecordOf(typeof data === 'string' ? data : new TextDecoder().decode(data));
		if (message === null) return;
		if (message.setupComplete !== undefined) return this.becomeReady();
		const content = isRecord(message.serverContent) ? message.serverContent : null;
		if (content === null) return;
		const transcription = isRecord(content.outputTranscription) ? content.outputTranscription.text : null;
		if (typeof transcription === 'string' && transcription !== '') this.listener.onText(transcription);
		for (const audio of audioPartsOf(content.modelTurn)) this.listener.onAudio(audio);
	}

	private becomeReady(): void {
		this.isReady = true;
		for (const message of this.waiting) this.socket?.send(message);
		this.waiting = [];
	}

	private end(reason: string): void {
		if (this.isClosed) return;
		this.isClosed = true;
		this.waiting = [];
		try {
			this.socket?.close(1000, 'done');
		} catch (closed) {
			if (!(closed instanceof TypeError)) throw closed;
		}
		this.listener.onClosed(`${this.target}: ${reason}`);
	}
}

function audioPartsOf(modelTurn: unknown): Uint8Array[] {
	if (!isRecord(modelTurn) || !Array.isArray(modelTurn.parts)) return [];
	return modelTurn.parts.flatMap((part: unknown) => {
		const inline = isRecord(part) && isRecord(part.inlineData) ? part.inlineData.data : null;
		return typeof inline === 'string' ? [bytesOfBase64(inline)] : [];
	});
}

function parsedRecordOf(text: string): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(text);
		return isRecord(parsed) ? parsed : null;
	} catch (thrown) {
		if (thrown instanceof SyntaxError) return null;
		throw thrown;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
