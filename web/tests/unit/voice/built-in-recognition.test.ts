import { expect, test } from 'bun:test';
import { BuiltInRecognition } from '../../../src/lib/voice/built-in-recognition';

type Heard = { transcript: string; isFinal?: boolean };
type Handlers = ConstructorParameters<typeof BuiltInRecognition>[0];

class FakeRecognizer implements Handlers {
	lang = '';
	continuous = false;
	interimResults = false;
	onstart: Handlers['onstart'] = null;
	onresult: Handlers['onresult'] = null;
	onerror: Handlers['onerror'] = null;
	onend: Handlers['onend'] = null;
	start = (): void => {};
	stop = (): void => this.onend?.();
	abort = (): void => this.onend?.();

	hear(...heard: Heard[]): void {
		const results = heard.map(({ transcript, isFinal = false }) => {
			const alternatives = [{ transcript, confidence: 1 }];
			return Object.assign(alternatives, { isFinal, item: (index: number) => alternatives[index] });
		});
		this.onresult?.({ results: Object.assign(results, { item: (index: number) => results[index] }) });
	}
}

function listeningWith(recognizer: FakeRecognizer, giveUp = (): void => {}): BuiltInRecognition {
	const recognition = new BuiltInRecognition(recognizer, 'ko', { hearWords: () => {}, giveUp });
	recognizer.onstart?.();
	return recognition;
}

function inBrowser<Result>(userAgent: string, act: () => Result): Result {
	const actual = navigator.userAgent;
	Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true });
	try {
		return act();
	} finally {
		Object.defineProperty(navigator, 'userAgent', { value: actual, configurable: true });
	}
}

test('a sentence is parted from the one before it, and a word still being heard is not split', async () => {
	const recognizer = new FakeRecognizer();
	const recognition = listeningWith(recognizer);

	recognizer.hear({ transcript: '내일 일정 알려 줘', isFinal: true }, { transcript: '회의' }, { transcript: '를 잡아 줘' });

	expect(await recognition.finish()).toBe('내일 일정 알려 줘 회의를 잡아 줘');
});

test('what was said before the recognizer stopped by itself is kept', async () => {
	const recognizer = new FakeRecognizer();
	const recognition = listeningWith(recognizer);

	recognizer.hear({ transcript: '내일 일정 알려 줘', isFinal: true });
	recognizer.onerror?.({ error: 'no-speech' });
	recognizer.onend?.();
	recognizer.hear({ transcript: '회의를 잡아 줘' });

	expect(await recognition.finish()).toBe('내일 일정 알려 줘 회의를 잡아 줘');
});

test('words heard before the recognizer failed are kept', async () => {
	const recognizer = new FakeRecognizer();
	const recognition = listeningWith(recognizer);

	recognizer.hear({ transcript: '내일 일정' });
	recognizer.onerror?.({ error: 'network' });
	recognizer.onend?.();

	expect(await recognition.finish()).toBe('내일 일정');
});

test('a recognizer that failed before it heard a word gives up at once', () => {
	const recognizer = new FakeRecognizer();
	let hasGivenUp = false;
	listeningWith(recognizer, () => (hasGivenUp = true));

	recognizer.onerror?.({ error: 'network' });
	recognizer.onend?.();

	expect(hasGivenUp).toBe(true);
});

test('words are not repeated on an Android browser that marks partial results as final', async () => {
	const recognizer = new FakeRecognizer();
	const recognition = inBrowser('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36', () =>
		listeningWith(recognizer)
	);

	const partials = [{ transcript: '내일' }, { transcript: '내일 일정' }];
	recognizer.hear(...(recognizer.continuous ? partials.map((partial) => ({ ...partial, isFinal: true })) : partials.slice(-1)));

	expect(await recognition.finish()).toBe('내일 일정');
});
