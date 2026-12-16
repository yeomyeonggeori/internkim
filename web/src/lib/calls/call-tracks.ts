export const callTrackNames = ['audio', 'video'] as const;

export type CallTrackName = (typeof callTrackNames)[number];
