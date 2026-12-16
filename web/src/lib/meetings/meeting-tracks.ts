export const meetingTrackNames = ['audio', 'video'] as const;

export type MeetingTrackName = (typeof meetingTrackNames)[number];
