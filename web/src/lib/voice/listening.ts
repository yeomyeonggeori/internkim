import type { Locale } from '$lib/i18n/locale';
import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
import { hasPhoneRecognition, listenWithThePhone } from '$lib/native-shell/speech-recognition';
import { hasBuiltInRecognition, listenWithTheBrowser } from './built-in-recognition';
import { startRecording } from './recording';
import { recognizedLanguages, type Listening } from './spoken-words';

type Listener = { locale: Locale; hearWords: (words: string) => void; giveUp: () => void };

export function hearsWithoutTheHost(): boolean {
	return isInsideTauriPhoneShell() ? hasPhoneRecognition() : hasBuiltInRecognition();
}

export function listenOnThisDevice({ locale, hearWords, giveUp }: Listener): Promise<Listening> {
	if (isInsideTauriPhoneShell()) return listenWithThePhone(recognizedLanguages[locale], hearWords);
	return listenWithTheBrowser(locale, { hearWords, giveUp });
}

export async function recordForTheHost(transcribe: (recording: Blob) => Promise<string>): Promise<Listening> {
	const recording = await startRecording();
	return {
		level: recording.level,
		finish: async () => {
			await recording.stop();
			return transcribe(await recording.wav());
		},
		cancel: () => void recording.stop()
	};
}
