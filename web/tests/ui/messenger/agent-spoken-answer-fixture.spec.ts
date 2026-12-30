import { expect, test, type Locator, type Page } from '@playwright/test';
import { wavOf } from '../../../src/lib/voice/wav';
import { WorkspaceLoadingFixture, prepareWorkspaceLoading } from '../shell/workspace-loading-fixture';
import { waitForHydration } from '../support/hydration';
import { insideTheIPhoneApp, invocationsOf, withTheSpeechPlugin } from '../support/iphone-app';
import { storeUploads } from './messenger-video-send';

test.use({ locale: 'ko-KR' });

const conversationID = 'dm-agent';
const spokenSeconds = 60;
const spokenAnswer = Buffer.from(wavOf(new Float32Array(spokenSeconds * 8000), 8000)).toString('base64');
const members = [{ id: '10000000-0000-4000-8000-000000000001', name: '이샘플', email: 'member@example.com', messenger: { buzz: 'pk-reader' }, is_admin: true }];

type Message = { id: string; parentID?: string; authorExternalID: string; body: string; postedAt: string; answeredMessageIDs?: string[]; isCheckpoint?: boolean };

class SpokenQuestionFixture extends WorkspaceLoadingFixture {
	readonly readAloud: unknown[] = [];
	readonly messages: Message[] = [];
	nextSpoken = '';
	hostSpeech = { state: 'ready', fraction: 1 };
	readonly sentAsTranscribed: unknown[] = [];

	tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'speech_status_get') return this.hostSpeech;
		if (name === 'speech_transcribe') return { text: this.nextSpoken };
		if (name === 'speech_settings_get') return { voice: 'F1' };
		if (name === 'speech_synthesize') {
			this.readAloud.push(input.text);
			return { attachments: [{ contentBase64: spokenAnswer, contentType: 'audio/wav' }] };
		}
		return super.tool(name, input);
	}

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.conversations.list') return { status: 200, body: { conversations: [this.conversation] } };
		if (capability === 'person.dm.ensure') return { status: 200, body: this.conversation };
		if (capability === 'person.people.list') return { status: 200, body: { people: [{ externalID: 'pk-agent', name: '김인턴' }], agentExternalID: 'pk-agent' } };
		if (capability === 'person.messages.list') return { status: 200, body: { messages: this.messages.map(asSent), hasMoreBefore: false } };
		if (capability === 'person.inbox.list') return { status: 200, body: { items: [] } };
		if (capability === 'person.message.send') this.sentAsTranscribed.push(body.isTranscribed);
		if (capability === 'person.message.send') return { status: 200, body: asSent(this.keep('pk-reader', String(body.body), parentOf(body))) };
		return super.host(capability, body);
	}

	reply(body: string, facts: Partial<Message> = {}): void {
		const question = this.messages.findLast((message) => message.authorExternalID === 'pk-reader');
		if (!question) throw new Error('nothing was asked yet');
		this.keep('pk-agent', body, question.parentID ?? question.id, { answeredMessageIDs: [question.id], ...facts });
	}

	private readonly conversation = { id: conversationID, name: '김인턴', kind: 'dm', isPrivate: true, isWithTheAgent: true, participantExternalIDs: ['pk-reader', 'pk-agent'] };

	private keep(authorExternalID: string, body: string, parentID?: string, facts: Partial<Message> = {}): Message {
		const position = this.messages.length;
		const message = { id: `message-${position}`, authorExternalID, body, parentID, postedAt: new Date(Date.UTC(2026, 9, 6, 3, 0, position)).toISOString(), ...facts };
		this.messages.push(message);
		return message;
	}
}

function parentOf(body: Record<string, unknown>): string | undefined {
	return typeof body.parentID === 'string' ? body.parentID : undefined;
}

function asSent(message: Message): object {
	return { ...message, conversationID, reactions: [], attachments: [] };
}

async function giveThePageAMicrophone(page: Page): Promise<void> {
	await page.addInitScript(() => {
		MediaDevices.prototype.getUserMedia = async () => {
			const context = new AudioContext();
			const microphone = context.createMediaStreamDestination();
			const voice = context.createOscillator();
			voice.connect(microphone);
			voice.start();
			return microphone.stream;
		};
	});
}

async function giveThePageARecognizerThatIsRefused(page: Page): Promise<void> {
	await page.addInitScript(() => {
		class RefusedRecognizer {
			onerror?: (event: { error: string }) => void;
			onend?: () => void;
			start(): void {
				setTimeout(() => {
					this.onerror?.({ error: 'service-not-allowed' });
					this.onend?.();
				});
			}
			stop(): void {}
			abort(): void {}
		}
		Object.assign(window, { SpeechRecognition: RefusedRecognizer });
	});
}

async function giveThePageARecognizerThatHears(page: Page): Promise<(words: string) => Promise<void>> {
	await page.addInitScript(() => {
		MediaDevices.prototype.getUserMedia = () => Promise.reject(new Error('the recognizer has the microphone'));
		class HearingRecognizer {
			onstart?: () => void;
			onresult?: (event: { results: object[] }) => void;
			onend?: () => void;
			start(): void {
				this.onstart?.();
				Object.assign(window, { hearWords: (transcript: string) => this.onresult?.({ results: [[{ transcript }]] }) });
			}
			stop(): void {
				this.onend?.();
			}
			abort(): void {}
		}
		Object.assign(window, { SpeechRecognition: HearingRecognizer });
	});
	return (words) => page.evaluate((spoken) => Reflect.get(window, 'hearWords')(spoken), words);
}

async function openTheAgentTab(page: Page, fixture: SpokenQuestionFixture): Promise<void> {
	await page.setViewportSize({ width: 1280, height: 900 });
	await prepareWorkspaceLoading(page, fixture);
	await page.route('http://127.0.0.1:56801/rest/v1/member?**', async (route) => {
		if (route.request().url().includes('user_id=eq.')) return route.fallback();
		await route.fulfill({ json: members });
	});
	await page.route(storeUploads, (route) => route.fulfill({ json: { Key: 'asset/stored' } }));
	await page.goto('/assistant');
	await waitForHydration(page);
}

function loudBarsIn(composer: Locator): Promise<number> {
	return composer.locator('.voice-wave span').evaluateAll((bars) => bars.filter((bar) => bar.getBoundingClientRect().height > 8).length);
}

async function askByVoice(page: Page, fixture: SpokenQuestionFixture, question: string): Promise<void> {
	fixture.nextSpoken = question;
	const composer = page.locator('.channel-composer:visible');
	await composer.getByRole('button', { name: '말로 물어보기' }).click();
	await expect.poll(() => loudBarsIn(composer)).toBeGreaterThan(10);
	await composer.getByRole('button', { name: '녹음 마치기' }).click();
	await expect.poll(() => fixture.messages.at(-1)?.body).toBe(question);
}

test('words show while they are spoken and are sent as heard, before the company computer can transcribe', async ({ page }) => {
	const fixture = new SpokenQuestionFixture();
	fixture.hostSpeech = { state: 'preparing', fraction: 0.4 };
	const speak = await giveThePageARecognizerThatHears(page);
	await openTheAgentTab(page, fixture);

	const composer = page.locator('.channel-composer:visible');
	await composer.getByRole('button', { name: '말로 물어보기' }).click();
	await expect(composer.getByText('듣는 중')).toBeVisible();
	await speak('오늘 일정');
	await expect(composer.getByText('오늘 일정')).toBeVisible();
	await speak('오늘 일정 알려줘');
	await composer.getByRole('button', { name: '녹음 마치기' }).click();

	await expect.poll(() => fixture.messages.at(-1)?.body).toBe('오늘 일정 알려줘');
});

test('a message tells the agent it was transcribed when any of its words were spoken', async ({ page }) => {
	const fixture = new SpokenQuestionFixture();
	const speak = await giveThePageARecognizerThatHears(page);
	await openTheAgentTab(page, fixture);
	const composer = page.locator('.channel-composer:visible');
	const say = async (words: string) => {
		await composer.getByRole('button', { name: '말로 물어보기' }).click();
		await expect(composer.getByText('듣는 중')).toBeVisible();
		await speak(words);
		await composer.getByRole('button', { name: '녹음 마치기' }).click();
	};

	await say('오늘 일정 알려줘');
	await expect.poll(() => fixture.sentAsTranscribed).toEqual([true]);

	await composer.getByRole('combobox').fill('박예시 님께');
	await say('메일 보내 줘');
	await expect(composer.getByRole('combobox')).toHaveText('박예시 님께 메일 보내 줘');
	await composer.getByRole('button', { name: '보내기' }).click();
	await expect.poll(() => fixture.sentAsTranscribed).toEqual([true, true]);

	await composer.getByRole('combobox').fill('고마워');
	await composer.getByRole('button', { name: '보내기' }).click();
	await expect.poll(() => fixture.sentAsTranscribed).toEqual([true, true, false]);
});

test('in the iPhone app the phone hears the question', async ({ page }) => {
	const fixture = new SpokenQuestionFixture();
	fixture.hostSpeech = { state: 'preparing', fraction: 0.4 };
	await insideTheIPhoneApp(page);
	await withTheSpeechPlugin(page, '오늘 일정 알려줘');
	await openTheAgentTab(page, fixture);

	const composer = page.locator('.channel-composer:visible');
	await composer.getByRole('button', { name: '말로 물어보기' }).click();
	await expect(composer.getByText('오늘 일정 알려줘')).toBeVisible();
	await composer.getByRole('button', { name: '녹음 마치기' }).click();

	await expect.poll(() => fixture.messages.at(-1)?.body).toBe('오늘 일정 알려줘');
	expect(fixture.sentAsTranscribed).toEqual([true]);
	expect(await invocationsOf(page, 'plugin:speech-recognition|listen')).toEqual([expect.objectContaining({ language: 'ko-KR' })]);
});

test('what was asked by voice is answered aloud in its chat, and Stop ends the reading', async ({ page }) => {
	const fixture = new SpokenQuestionFixture();
	await giveThePageAMicrophone(page);
	await giveThePageARecognizerThatIsRefused(page);
	await openTheAgentTab(page, fixture);

	await askByVoice(page, fixture, '오늘 일정 알려줘');
	fixture.reply('일정을 찾고 있어요', { isCheckpoint: true });
	await expect(page.getByText('일정을 찾고 있어요')).toBeVisible();
	fixture.reply('10시에 **주간 회의**가 있어요');
	await expect.poll(() => fixture.readAloud).toEqual(['10시에 주간 회의가 있어요']);

	const stop = page.getByRole('button', { name: '중단' });
	await stop.click();
	await expect(stop).toBeHidden();

	await askByVoice(page, fixture, '오늘 일정 알려줘');
	fixture.reply('11시로 옮겨졌어요');
	await expect.poll(() => fixture.readAloud).toEqual(['10시에 주간 회의가 있어요', '11시로 옮겨졌어요']);
});
