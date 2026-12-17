export type HostAttachment = { role: 'host'; seenAt: number; isRetired: boolean; delivers: string[] };
export type ClientAttachment = { role: 'client'; memberID: string };
export type StreamAttachment = { role: 'stream'; streamID: string; isClosing: boolean };
export type WorkerAttachment = { role: 'worker'; boxKey: string; free?: number };
export type DesktopAttachment = { role: 'desktop'; ownerEmail: string; runs: string[]; answersProbes: boolean; free?: number };
export type ScreenSide = 'watcher' | 'shown';
export type ScreenAttachment = { role: 'screen'; screenID: string; side: ScreenSide };
export type SocketAttachment = ScreenAttachment | HostAttachment | ClientAttachment | StreamAttachment | WorkerAttachment | DesktopAttachment;

export const hostTag = 'host';
export const clientTag = 'client';
export const streamTag = 'stream';
export const workerTag = 'worker';
export const desktopTag = 'desktop';

export function workerTagOf(boxKey: string): string {
	return `worker:${boxKey}`;
}

export function desktopTagOf(ownerEmail: string): string {
	return `desktop:${ownerEmail}`;
}

export function screenTagOf(screenID: string): string {
	return `screen:${screenID}`;
}

export function memberTagOf(memberID: string): string {
	return `member:${memberID}`;
}

export function streamTagOf(streamID: string): string {
	return `stream:${streamID}`;
}

export function socketAttachmentOf(socket: WebSocket): SocketAttachment | null {
	const kept: unknown = socket.deserializeAttachment();
	if (typeof kept !== 'object' || kept === null) return null;
	const record: Record<string, unknown> = { ...kept };
	if (record.role === 'host' && typeof record.seenAt === 'number') {
		return { role: 'host', seenAt: record.seenAt, isRetired: record.isRetired === true, delivers: stringsOf(record.delivers) };
	}
	if (record.role === 'client' && typeof record.memberID === 'string') {
		return { role: 'client', memberID: record.memberID };
	}
	if (record.role === 'worker' && typeof record.boxKey === 'string') {
		return typeof record.free === 'number' && Number.isFinite(record.free)
			? { role: 'worker', boxKey: record.boxKey, free: record.free }
			: { role: 'worker', boxKey: record.boxKey };
	}
	if (record.role === 'desktop' && typeof record.ownerEmail === 'string') {
		const desktop = { role: 'desktop', ownerEmail: record.ownerEmail, runs: stringsOf(record.runs), answersProbes: record.answersProbes === true } as const;
		return typeof record.free === 'number' && Number.isFinite(record.free) ? { ...desktop, free: record.free } : desktop;
	}
	if (record.role === 'screen' && typeof record.screenID === 'string' && (record.side === 'watcher' || record.side === 'shown')) {
		return { role: 'screen', screenID: record.screenID, side: record.side };
	}
	if (record.role === 'stream' && typeof record.streamID === 'string') {
		return { role: 'stream', streamID: record.streamID, isClosing: record.isClosing === true };
	}
	return null;
}

function stringsOf(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}
