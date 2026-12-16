import type { z } from 'zod';
import type { RecordContext } from './company';
import {
	defaultSpeechVoice,
	speechSettingsResultSchema,
	type SpeechSettingsResult,
	type speechSettingsSetInputSchema
} from '../catalog/speech';
import { refusalOfPostgresError } from '../refusal';

export type SpeechSettingsSetInput = z.infer<typeof speechSettingsSetInputSchema>;

function answeredFrom(stored: unknown): SpeechSettingsResult {
	const kept = speechSettingsResultSchema.partial().safeParse(stored);
	return { voice: (kept.success && kept.data.voice) || defaultSpeechVoice };
}

export async function speechSettingsGet(context: RecordContext): Promise<SpeechSettingsResult> {
	const { data, error } = await context.caller.rpc('my_speech_settings');
	if (error) throw refusalOfPostgresError(error);
	return answeredFrom(data);
}

export async function speechSettingsSet(context: RecordContext, input: SpeechSettingsSetInput): Promise<SpeechSettingsResult> {
	const { data, error } = await context.caller.rpc('speech_settings_set', { chosen: { voice: input.voice } });
	if (error) throw refusalOfPostgresError(error);
	return answeredFrom(data);
}
