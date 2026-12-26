import { afterAll, beforeAll, expect, mock, test } from 'bun:test';

mock.module('../../../src/lib/voice/speech', () => ({
	chosenVoice: async () => 'F1',
	spokenAudioOf: async (text: string) => new Blob([text], { type: 'audio/wav' })
}));

class SafariAudio {
	static isPressing = false;
	src = '';
	onended: (() => void) | null = null;
	onerror: (() => void) | null = null;
	#hasPlayedInAPress = false;

	async play(): Promise<void> {
		this.#hasPlayedInAPress ||= SafariAudio.isPressing;
		if (!this.#hasPlayedInAPress) throw new DOMException('play() needs a press', 'NotAllowedError');
	}

	pause(): void {}
}

const replaced = { Audio: Reflect.get(globalThis, 'Audio'), $state: Reflect.get(globalThis, '$state') };

beforeAll(() => {
	Reflect.set(globalThis, 'Audio', SafariAudio);
	Reflect.set(globalThis, '$state', <Value>(value: Value): Value => value);
});

afterAll(() => {
	for (const [name, original] of Object.entries(replaced)) {
		if (original === undefined) Reflect.deleteProperty(globalThis, name);
		else Reflect.set(globalThis, name, original);
	}
});

function press(act: () => void): void {
	SafariAudio.isPressing = true;
	act();
	SafariAudio.isPressing = false;
}

test('an answer that comes long after the press on the microphone still plays in Safari', async () => {
	const { speechPlayback } = await import('../../../src/lib/voice/speech-playback.svelte');

	press(() => speechPlayback.prepareDuringPress());
	await speechPlayback.speak('answer-1', '10시에 회의가 있어요');
	expect(speechPlayback.isSpeaking).toBe(true);

	speechPlayback.stop();
	await speechPlayback.speak('answer-2', '11시로 옮겨졌어요');
	expect(speechPlayback.isSpeaking).toBe(true);
});
