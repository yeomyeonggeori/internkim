export type AttendanceAnnouncement =
	| { what: 'clock'; colleagues: boolean; targetMemberID?: string; refreshOnly?: boolean }
	| { what: 'leave' };

export type AttendanceAnnouncer = (announcement: AttendanceAnnouncement) => Promise<void>;
