import { describe, expect, test } from 'bun:test';
import { MeetingRoom, pauseBeforeInterpretingMilliseconds, type RoomSocket, type RoomStorage } from './meeting-room';
import type { MeetingApp, TranslationAsked } from './meeting-app';
import { segmentFrameOf, spokenSentenceOfFrame, type FromRoom } from '../../../web/src/lib/meetings/meeting-room-protocol';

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
}

const asked: TranslationAsked[] = [];

const app: MeetingApp = {
	admits: () => Promise.resolve(200),
	transcribe: (_token, wav) => Promise.resolve({ text: new TextDecoder().decode(wav), language: 'ko' }),
	async translate(_token, translation, hear) {
		asked.push(translation);
		hear({ into: 'en' });
		hear({ sentence: `[${translation.text}] 1`, conversions: [] });
		hear({ sentence: `[${translation.text}] 2`, conversions: [{ original: '₩10,000,000', converted: '$7,300' }] });
	},
	speak: (_token, text) => Promise.resolve({ pcm: new TextEncoder().encode(text), sampleRate: 24_000 })
};

function segmentOf(sequence: number, words: string, print: number[]): ArrayBuffer {
	const frame = segmentFrameOf({ sequence, spokenAt: new Date(Date.UTC(2026, 11, 17, 10, 0, sequence)).toISOString(), seconds: 3, voicePrint: print, wav: new TextEncoder().encode(words) });
	return frame.slice().buffer;
}

function afterThePause(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, pauseBeforeInterpretingMilliseconds + 100));
}

async function roomWithOneDevice(): Promise<{ room: MeetingRoom; device: HeldSocket }> {
	const room = new MeetingRoom(new HeldStorage(), app);
	await room.load();
	const device = new HeldSocket();
	room.admit(device, { memberID: 'member-1', token: 'token-1' });
	return { room, device };
}

describe('a meeting room interprets a turn once the room falls quiet', () => {
	test('it transcribes and translates each utterance, then speaks the turn in order after the pause', async () => {
		const { room, device } = await roomWithOneDevice();
		room.hear(device, JSON.stringify({ type: 'speaking' }));
		room.hear(device, segmentOf(1, '첫 문장', [1, 0, 0]));
		room.hear(device, JSON.stringify({ type: 'speaking' }));
		room.hear(device, segmentOf(2, '둘째 문장', [0, 1, 0]));
		await afterThePause();
		await afterThePause();

		const utterances = device.messages.flatMap((message) => (message.type === 'utterance' ? [message.utterance] : []));
		const finished = utterances.filter((utterance) => utterance.isFinal);
		expect(finished.map((utterance) => [utterance.text, utterance.speakerLabel, utterance.translation])).toEqual([
			['첫 문장', 'A', '[첫 문장] 1 [첫 문장] 2'],
			['둘째 문장', 'B', '[둘째 문장] 1 [둘째 문장] 2']
		]);
		expect(finished[0].conversions).toEqual([{ original: '₩10,000,000', converted: '$7,300' }]);
		expect(asked.at(-1)).toMatchObject({ from: 'ko', between: ['ko', 'en'], earlier: ['첫 문장'] });
		const spoken = device.frames.map((frame) => new TextDecoder().decode(spokenSentenceOfFrame(frame)?.pcm));
		expect(spoken).toEqual(['[첫 문장] 1', '[첫 문장] 2', '[둘째 문장] 1', '[둘째 문장] 2']);
	});

	test('the side an utterance is shown on follows the translation, not the transcriber\'s guess at its language', async () => {
		const misheard: MeetingApp = { ...app, transcribe: () => Promise.resolve({ text: '서로 합니다', language: 'en' }) };
		const room = new MeetingRoom(new HeldStorage(), misheard);
		await room.load();
		const device = new HeldSocket();
		room.admit(device, { memberID: 'member-1', token: 'token-1' });
		room.hear(device, segmentOf(1, '서로 합니다', [1, 0, 0]));
		await afterThePause();
		const last = device.messages.findLast((message) => message.type === 'utterance');
		expect(last?.type === 'utterance' && last.utterance.language).toBe('ko');
		expect(asked.at(-1)?.from).toBe('en');
	});

	test('nothing is spoken while someone is still speaking', async () => {
		const { room, device } = await roomWithOneDevice();
		room.hear(device, segmentOf(1, '말하는 중', [1, 0, 0]));
		room.hear(device, JSON.stringify({ type: 'speaking' }));
		await afterThePause();
		expect(device.frames).toEqual([]);
		room.hear(device, JSON.stringify({ type: 'silent' }));
		await afterThePause();
		expect(device.frames.length).toBe(2);
	});

	test('a skipped turn stops being spoken', async () => {
		const { room, device } = await roomWithOneDevice();
		room.hear(device, segmentOf(1, '건너뛸 말', [1, 0, 0]));
		room.hear(device, JSON.stringify({ type: 'skip' }));
		await afterThePause();
		expect(device.frames).toEqual([]);
		expect(device.messages.some((message) => message.type === 'skipped')).toBe(true);
	});

	test('a room that is only taking notes transcribes without interpreting', async () => {
		const { room, device } = await roomWithOneDevice();
		room.hear(device, JSON.stringify({ type: 'settings', settings: { mode: 'off', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null } }));
		room.hear(device, segmentOf(1, '기록만', [1, 0, 0]));
		await afterThePause();
		const last = device.messages.findLast((message) => message.type === 'utterance');
		expect(last?.type === 'utterance' && last.utterance).toMatchObject({ text: '기록만', translation: '', isFinal: true });
		expect(device.frames).toEqual([]);
	});

	test('with notes off the room keeps nothing it hears and stops interpreting', async () => {
		const { room, device } = await roomWithOneDevice();
		room.hear(device, segmentOf(1, '끄기 전에 한 말', [1, 0, 0]));
		room.hear(device, JSON.stringify({ type: 'settings', settings: { isTranscribing: false, mode: 'consecutive', languages: ['ko', 'en'], tone: 'casual', exchangeRate: null } }));
		room.hear(device, segmentOf(2, '끈 뒤에 한 말', [1, 0, 0]));
		await afterThePause();
		const kept = device.messages.flatMap((message) => (message.type === 'utterance' ? [message.utterance.text] : []));
		expect(kept).not.toContain('끈 뒤에 한 말');
		expect(device.frames).toEqual([]);
		expect(device.messages.some((message) => message.type === 'skipped')).toBe(true);
	});

	test('a device that enters later is handed what the room already holds', async () => {
		const { room, device } = await roomWithOneDevice();
		room.hear(device, segmentOf(1, '먼저 한 말', [1, 0, 0]));
		await afterThePause();
		const later = new HeldSocket();
		room.admit(later, { memberID: 'member-2', token: 'token-2' });
		const [handed] = later.messages;
		expect(handed?.type === 'room' && handed.utterances.map((utterance) => utterance.text)).toEqual(['먼저 한 말']);
		expect(handed?.type === 'room' && handed.speakers).toEqual([{ label: 'A' }]);
	});
});
