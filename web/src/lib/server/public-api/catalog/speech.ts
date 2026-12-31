import { z } from 'zod';

import {
  CapabilityAnsweredBy,
  CapabilityEstimatedLatency,
  CapabilityModelVisibility,
  CapabilitySideEffect,
  ResourceEffectIdentity,
} from './protocol';
import { attachedFileNaming, attachmentsSchema } from './attachments';
import { ResourceMutationEffect, type CapabilityToolDefinition } from './definition';

export const speechVoices = ['M1', 'M2', 'M3', 'M4', 'M5', 'F1', 'F2', 'F3', 'F4', 'F5'] as const;

export const speechSettingVoices = ['M2', 'F1'] as const;

export const defaultSpeechVoice = 'M2';

export const speechLanguages = ['ko', 'en'] as const;

export const speechStates = ['ready', 'preparing', 'failed'] as const;

export const longestSpokenText = 4000;

const speechSettingVoiceSchema = z.enum(speechSettingVoices).describe('M2 is a man\'s voice and F1 a woman\'s.');

export const speechTranscribeInputSchema = z.strictObject({
  attachments: attachmentsSchema.length(1).describe(`The recording, a 16-bit PCM WAV, named ${attachedFileNaming}. It is read where it is, as the person asking.`),
  language: z.enum(speechLanguages).describe('The language spoken, which the recording is heard in. Left out, it is guessed. Only a computer whose speech_status_get names languages takes it.').optional(),
});

export const speechTranscribeResultSchema = z.strictObject({
  text: z.string(),
});

export const speechSynthesizeInputSchema = z.strictObject({
  text: z.string().trim().min(1).max(longestSpokenText),
  voice: z.enum(speechVoices),
  language: z.enum(speechLanguages).describe('How the text is read. Left out, text with any Hangul is read as Korean and anything else as English.').optional(),
});

const spokenAudioSchema = z.strictObject({
  filename: z.string().min(1),
  contentType: z.literal('audio/wav'),
  sizeBytes: z.number().int().positive(),
  contentBase64: z.string().min(1),
});

export const speechSynthesizeResultSchema = z.strictObject({
  voice: z.enum(speechVoices),
  language: z.enum(speechLanguages),
  attachments: z.array(spokenAudioSchema).length(1),
});

export const speechStatusGetInputSchema = z.strictObject({});

export const speechStatusGetResultSchema = z.strictObject({
  state: z.enum(speechStates),
  fraction: z.number().min(0).max(1).describe('How much of the speech models the company\'s computer holds, from 0 to 1.'),
  failure: z.string().optional(),
  languages: z.array(z.enum(speechLanguages)).describe('The languages speech_transcribe can be told to hear.').optional(),
});

export const speechSettingsGetInputSchema = z.strictObject({});

export const speechSettingsSetInputSchema = z.strictObject({
  voice: speechSettingVoiceSchema,
});

export const speechSettingsSetInputIntentSchema = speechSettingsSetInputSchema.partial();

export const speechSettingsResultSchema = z.strictObject({
  voice: speechSettingVoiceSchema,
});

const hidden = { modelVisibility: CapabilityModelVisibility.Hidden } as const;

export const speechToolDefinitions: CapabilityToolDefinition[] = [
  {
    ...hidden,
    name: 'speech_transcribe',
    namespace: 'speech',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_personal',
    policyResource: 'tool:speech_transcribe',
    description: 'Write down what is said in a recording the requester uploaded, on the company\'s own computer.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: speechTranscribeInputSchema,
    result: { schema: speechTranscribeResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    ...hidden,
    name: 'speech_synthesize',
    namespace: 'speech',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_personal',
    policyResource: 'tool:speech_synthesize',
    description: 'Read text aloud in one of the voices, on the company\'s own computer, and answer the audio.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Medium,
    inputSchema: speechSynthesizeInputSchema,
    result: { schema: speechSynthesizeResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    ...hidden,
    name: 'speech_status_get',
    namespace: 'speech',
    answeredBy: CapabilityAnsweredBy.Company,
    privacyClass: 'workspace_company',
    policyResource: 'tool:speech_status_get',
    description: 'Whether the company\'s computer can hear and speak yet: ready, preparing while it fetches its speech models, or failed with the reason.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: speechStatusGetInputSchema,
    result: { schema: speechStatusGetResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    ...hidden,
    name: 'speech_settings_get',
    namespace: 'speech',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:speech_settings_get',
    description: 'The voice the agent reads its answers to the requester in.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: speechSettingsGetInputSchema,
    result: { schema: speechSettingsResultSchema, effects: [] },
    sideEffect: CapabilitySideEffect.Read,
  },
  {
    ...hidden,
    name: 'speech_settings_set',
    namespace: 'speech',
    answeredBy: CapabilityAnsweredBy.Record,
    privacyClass: 'user_preference',
    policyResource: 'tool:speech_settings_set',
    description: 'Choose the voice the agent reads its answers to the requester in.',
    version: '1',
    estimatedLatency: CapabilityEstimatedLatency.Low,
    inputSchema: speechSettingsSetInputSchema,
    inputIntentSchema: speechSettingsSetInputIntentSchema,
    result: { schema: speechSettingsResultSchema, effects: [{ objectType: 'speech_settings', effect: ResourceMutationEffect.Updated, effectIdentity: ResourceEffectIdentity.Singleton }] },
    sideEffect: CapabilitySideEffect.WorkspaceWrite,
  },
];

export type SpeechSettingsResult = z.infer<typeof speechSettingsResultSchema>;
export type SpeechSynthesizeResult = z.infer<typeof speechSynthesizeResultSchema>;
export type SpeechTranscribeResult = z.infer<typeof speechTranscribeResultSchema>;
export type SpeechStatusGetResult = z.infer<typeof speechStatusGetResultSchema>;
