import { describe, expect, test } from 'bun:test';
import type { LiveTranslationListener, LiveTranslationOpener } from './live-translation';
import type { MeetingApp } from './meeting-app';
import type { MeteredUsage } from './meeting-live-interpreter';
import { MeetingRoom, interpreterInstructionsOf, pauseBeforeInterpretingMilliseconds, type RoomSocket, type RoomStorage } from './meeting-room';
import { interpretedAudioOfFrame, segmentFrameOf, speechFrameOf, type FromRoom } from '../../../web/src/lib/meetings/meeting-room-protocol';

class HeldStorage implements RoomStorage {
	readonly values = new Map<string, unknown>();
	get = (key: string) => Promise.resolve(this.values.get(key));
	put = (key: string, value: unknown) => Promise.resolve(void this.values.set(key, structuredClone(value)));
	delete = (key: string) => Promise.resolve(this.values.delete(key));
	list = ({ prefix }: { prefix: string }) => Promise.resolve(new Map([...this.values].filter(([key]) => key.startsWith(prefix))));
}

class HeldSocket implements RoomSocket {
	readonly messages: FromRoom[] = [];
	readonly frames: Uint8Array[] = [];
	send(message: string | Uint8Array): void {
		if (typeof message === 'string') this.messages.push(JSON.parse(message));
		else this.frames.push(message);
	}
	utterances() {
		return this.messages.flatMap((message) => (message.type === 'utterance' ? [message.utterance] : []));
	}
}

class HeldInterpreters {
	readonly sessions: { target: string; instructions: string; sent: number; listener: LiveTranslationListener; isClosed: boolean }[] = [];
	readonly open: LiveTranslationOpener = (target, instructions, listener) => {
		const session = { target, instructions, sent: 0, listener, isClosed: false };
		this.sessions.push(session);
		return { send: (pcm) => void (session.sent += pcm.byteLength), close: () => void (session.isClosed = true) };
	};
	into(target: string) {
		const session = this.sessions.find((candidate) => candidate.target === target && !candidate.isClosed);
		if (session === undefined) throw new Error('no session translates into ' + target);
		return session.listener;
	}
}

const charged: MeteredUsage[] = [];

const app: MeetingApp = {
	admits: () => Promise.resolve(200),
	transcribe: (_token, wav) => Promise.resolve({ text: new TextDecoder().decode(wav) }),
	translate: (_token, asked, hear) => {
		hear({ into: 'en' });
		hear({ sentence: `in English: ${asked.text}`, conversions: [] });
		return Promise.resolve();
	},
	chargeInterpretation: (_token, _meetingID, usage) => Promise.resolve(void charged.push(usage))
};

const speech = new Uint8Array(3_200);
const loud = (level: number) => new Uint8Array(new Int16Array([level, -level]).buffer);

function wait(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function roomWithOneDevice(settings?: object) {
	const interpreters = new HeldInterpreters();
	const room = new MeetingRoom(new HeldStorage(), app, interpreters.open);
	await room.load();
	const device = new HeldSocket();
	room.admit(device, { memberID: 'member-1', token: 'token-1' });
	if (settings) room.hear(device, JSON.stringify({ type: 'settings', settings }));
	return { room, device, interpreters };
}

function say(room: MeetingRoom, device: HeldSocket, sequence: number, words: string): void {
	room.hear(device, speechFrameOf({ sequence, pcm: speech }).slice().buffer);
	room.hear(device, segmentFrameOf({ sequence, spokenAt: new Date().toISOString(), seconds: 3, voicePrint: [1, 0, 0], wav: new TextEncoder().encode(words) }).slice().buffer);
}

const consecutive = { isTranscribing: true, mode: 'consecutive', languages: ['ko', 'en'], tone: 'professional', exchangeRate: null };

describe('a meeting room interprets what it hears, audio to audio', () => {
	test('speech goes to a session for each of the two languages, and the record keeps who said what', async () => {
		const { room, device, interpreters } = await roomWithOneDevice();
		say(room, device, 1, '안녕하세요');
		await wait(50);
		expect(interpreters.sessions.map((session) => session.target).sort()).toEqual(['en', 'ko']);
		expect(interpreters.sessions.every((session) => session.sent >= speech.byteLength)).toBe(true);
		expect(device.utterances().at(-1)).toMatchObject({ text: '안녕하세요', speakerLabel: 'A', isFinal: true });
	});

	test('in person, the interpretation waits for the room to fall quiet and then plays in full, leaving out silence', async () => {
		const { room, device, interpreters } = await roomWithOneDevice(consecutive);
		say(room, device, 1, '계약 금액은 삼억 원입니다');
		await wait(700);
		interpreters.into('en').onAudio(loud(12_000));
		interpreters.into('en').onAudio(new Uint8Array(4));
		expect(device.frames).toEqual([]);
		await wait(pauseBeforeInterpretingMilliseconds + 3_500);
		const played = device.frames.map((frame) => interpretedAudioOfFrame(frame));
		const utterance = device.utterances().at(-1);
		expect(played.map((audio) => [audio?.utteranceKey, Array.from(audio?.pcm ?? [])])).toEqual([[utterance?.key, Array.from(loud(12_000))]]);
		expect(utterance).toMatchObject({ language: 'ko', translation: 'in English: 계약 금액은 삼억 원입니다' });
	}, 10_000);

	test('a sound the device dismisses as noise leaves no line and does not hold the interpretation back', async () => {
		const { room, device, interpreters } = await roomWithOneDevice(consecutive);
		room.hear(device, speechFrameOf({ sequence: 1, pcm: speech }).slice().buffer);
		room.hear(device, JSON.stringify({ type: 'silent', sequence: 1 }));
		say(room, device, 2, '진짜 한 말');
		await wait(700);
		interpreters.into('en').onAudio(loud(12_000));
		await wait(pauseBeforeInterpretingMilliseconds + 3_500);
		expect(device.frames.length).toBe(1);
		expect(device.messages.some((message) => message.type === 'forgotten')).toBe(true);
		expect(device.utterances().filter((utterance) => utterance.isFinal).map((utterance) => utterance.text)).toEqual(['진짜 한 말']);
	}, 10_000);

	test('in a call, the interpretation plays the moment it is made', async () => {
		const { room, device, interpreters } = await roomWithOneDevice({ ...consecutive, mode: 'simultaneous' });
		room.hear(device, speechFrameOf({ sequence: 1, pcm: speech }).slice().buffer);
		await wait(700);
		interpreters.into('ko').onAudio(loud(9_000));
		expect(device.frames.map((frame) => Array.from(interpretedAudioOfFrame(frame)?.pcm ?? []))).toEqual([Array.from(loud(9_000))]);
	});

	test('with notes off nothing is heard, interpreted or kept', async () => {
		const { room, device, interpreters } = await roomWithOneDevice({ ...consecutive, isTranscribing: false });
		say(room, device, 1, '끈 뒤에 한 말');
		await wait(50);
		expect(interpreters.sessions).toEqual([]);
		expect(device.utterances()).toEqual([]);
	});

	test('with interpretation off the room only keeps notes', async () => {
		const { room, device, interpreters } = await roomWithOneDevice({ ...consecutive, mode: 'off' });
		say(room, device, 1, '기록만');
		await wait(50);
		expect(interpreters.sessions).toEqual([]);
		expect(device.utterances().at(-1)).toMatchObject({ text: '기록만', isFinal: true });
	});

	test('the audio interpreted is charged when the last device leaves', async () => {
		const { room, device } = await roomWithOneDevice();
		charged.length = 0;
		say(room, device, 1, '요금');
		room.leave(device);
		await wait(50);
		expect(charged.length).toBe(1);
		expect(charged[0].inputSeconds).toBeGreaterThan(0);
	});

	test('a device that enters later is handed what the room already holds', async () => {
		const { room, device } = await roomWithOneDevice({ ...consecutive, mode: 'off' });
		say(room, device, 1, '먼저 한 말');
		await wait(50);
		const later = new HeldSocket();
		room.admit(later, { memberID: 'member-2', token: 'token-2' });
		const [handed] = later.messages;
		expect(handed?.type === 'room' && handed.utterances.map((utterance) => utterance.text)).toEqual(['먼저 한 말']);
		expect(handed?.type === 'room' && handed.speakers).toEqual([{ label: 'A' }]);
	});

	test('the interpreter is told the pinned rate when amounts are to be converted', () => {
		const instructions = interpreterInstructionsOf({ ...consecutive, mode: 'consecutive', languages: ['ko', 'en'], tone: 'professional', isTranscribing: true, exchangeRate: { base: 'USD', quote: 'KRW', rate: 1345, asOf: '' } });
		expect(instructions).toContain('1 USD is 1345 KRW');
	});
});
