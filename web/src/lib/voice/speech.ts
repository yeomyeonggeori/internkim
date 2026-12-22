import { invokeTool } from '$lib/public-api-call';
import { stagedInTheStore } from '$lib/transfer/company-transfer';
import { messagePlainText } from '$lib/messenger/message-plain-text';
import type {
	SpeechSettingsResult,
	SpeechStatusGetResult,
	SpeechSynthesizeResult,
	SpeechTranscribeResult
} from '$lib/server/public-api/catalog/speech';
import { bytesOfBase64 } from './wav';

export type SpeechStatus = SpeechStatusGetResult;

export type SpeechLanguage = NonNullable<SpeechStatus['languages']>[number];

export type Voice = SpeechSettingsResult['voice'];

export function readSpeechStatus(): Promise<SpeechStatus> {
	return invokeTool('speech_status_get', {});
}

export async function transcribed(recording: Blob, language: SpeechLanguage | undefined): Promise<string> {
	const path = await stagedInTheStore(recording, 'audio/wav', undefined, 'recording.wav');
	const result = await invokeTool<SpeechTranscribeResult>('speech_transcribe', { attachments: [path], ...(language && { language }) });
	return result.text.trim();
}

export async function chosenVoice(): Promise<Voice> {
	return (await invokeTool<SpeechSettingsResult>('speech_settings_get', {})).voice;
}

export function chooseVoice(voice: Voice): Promise<SpeechSettingsResult> {
	return invokeTool('speech_settings_set', { voice });
}

export async function spokenAudioOf(markdown: string, voice: Voice): Promise<Blob | null> {
	const text = messagePlainText(markdown);
	if (!text) return null;
	const result = await invokeTool<SpeechSynthesizeResult>('speech_synthesize', { text, voice });
	const audio = result.attachments[0];
	return new Blob([bytesOfBase64(audio.contentBase64)], { type: audio.contentType });
}
