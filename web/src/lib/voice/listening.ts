import type { Locale } from '$lib/i18n/locale';
import { isInsideTauriPhoneShell } from '$lib/native-shell/shell';
import { hasPhoneRecognition, listenWithThePhone } from '$lib/native-shell/speech-recognition';
import { hasBuiltInRecognition, startBuiltInRecognition } from './built-in-recognition';
import { startRecording } from './recording';
import { recognizedLanguages, type Listening } from './spoken-words';

type Listener = {
	locale: Locale;
	hearWords: (words: string) => void;
	transcribe: (recording: Blob) => Promise<string>;
};

export function hearsWithoutTheHost(): boolean {
	return isInsideTauriPhoneShell() ? hasPhoneRecognition() : hasBuiltInRecognition();
}

export async function startListening({ locale, hearWords, transcribe }: Listener): Promise<Listening> {
	if (isInsideTauriPhoneShell()) return listenWithThePhone(recognizedLanguages[locale], hearWords);
	const recording = await startRecording();
	const recognition = startBuiltInRecognition(recording.track, locale, hearWords);
	return {
		level: recording.level,
		finish: async () => {
			const recognized = recognition?.finish();
			await recording.stop();
			return (await recognized) || transcribe(await recording.wav());
		},
		cancel: () => {
			recognition?.cancel();
			void recording.stop();
		}
	};
}
