export type MeetingPerson = {
	key: string;
	name: string;
	memberID: string;
	isYou: boolean;
	isGuest: boolean;
	isMicrophoneOn: boolean;
	isSpeaking: boolean;
	video: MediaStream | null;
	audio: MediaStream | null;
};

export type SpaceEvidence = 'ultrasound' | 'voice' | 'manual';

export type MeetingSpace = {
	key: string;
	personKeys: string[];
	audibleKey: string | null;
	playbackKey: string;
	evidence: SpaceEvidence;
};

export interface MeetingSpaces {
	readonly list: MeetingSpace[];
	shareWith(personKey: string): void;
	leave(): void;
}

export interface OngoingMeeting {
	readonly title: string;
	readonly startedAt: Date;
	readonly people: MeetingPerson[];
	readonly spaces: MeetingSpaces | null;
	readonly isMicrophoneOn: boolean;
	readonly isCameraOn: boolean;
	setMicrophone(isOn: boolean): void;
	setCamera(isOn: boolean): void;
	copyLink(): void;
	leave(): void;
}

export type MeetingPanel = 'transcript' | 'people';

export type InterpretationView = 'pip' | 'expanded' | 'hidden';

export type MeetingStageView = {
	panel: MeetingPanel | null;
	interpretationView: InterpretationView;
	areCaptionsOn: boolean;
	isSettingsOpen: boolean;
};

export type PersonInSpace = { isAudible: boolean; playsSound: boolean };

export function spaceOf(spaces: MeetingSpaces | null, personKey: string): MeetingSpace | undefined {
	return spaces?.list.find((space) => space.personKeys.includes(personKey));
}

export function personInSpaceOf(spaces: MeetingSpaces | null, personKey: string): PersonInSpace | null {
	const space = spaceOf(spaces, personKey);
	if (!space) return null;
	return { isAudible: space.audibleKey === personKey, playsSound: space.playbackKey === personKey };
}

export type MeetingNoticeKind = 'missing' | 'unpaid' | 'unconfigured' | 'expired' | 'left';
