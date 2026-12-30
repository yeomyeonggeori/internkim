import { lastWordsAreOverdue, type Listening } from '$lib/voice/spoken-words';

export const speechRecognitionPresenceMarker = '__INTERNKIM_SPEECH_RECOGNITION__';

type Heard = { text: string };

export function hasPhoneRecognition(): boolean {
	return typeof window !== 'undefined' && speechRecognitionPresenceMarker in window;
}

export async function listenWithThePhone(language: string, hearWords: (words: string) => void): Promise<Listening> {
	const { Channel, invoke } = await import('@tauri-apps/api/core');
	let level = 0;
	let words = '';
	const onWords = new Channel<Heard>((heard) => {
		words = heard.text;
		hearWords(words);
	});
	const onLevel = new Channel<{ level: number }>();
	const started = new Promise<void>((resolve) => {
		onLevel.onmessage = (loudness) => {
			level = loudness.level;
			resolve();
		};
	});
	const heard = invoke<Heard>('plugin:speech-recognition|listen', { language, onLevel, onWords });
	await Promise.race([started, heard]);
	return {
		level: () => level,
		finish: async () => {
			await invoke('plugin:speech-recognition|finish');
			return Promise.race([heard.then(({ text }) => text), lastWordsAreOverdue().then(() => words)]);
		},
		cancel: () => void invoke('plugin:speech-recognition|cancel')
	};
}
