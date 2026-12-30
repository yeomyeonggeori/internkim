import type { Locale } from '$lib/i18n/locale';
import { startBuiltInRecognition } from './built-in-recognition';
import { startRecording } from './recording';

export type Listening = { level: () => number; finish: () => Promise<string>; cancel: () => void };

type Listener = {
	locale: Locale;
	hearWords: (words: string) => void;
	transcribe: (recording: Blob) => Promise<string>;
};

export async function startListening({ locale, hearWords, transcribe }: Listener): Promise<Listening> {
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
