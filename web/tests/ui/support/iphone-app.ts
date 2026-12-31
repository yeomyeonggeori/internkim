import { expect, type Page } from '@playwright/test';
import { ONBOARDING_COMPLETED_KEY } from '../../../src/lib/onboarding/first-run-state';

async function pastTheFirstRunTour(page: Page) {
	await page.addInitScript((completedKey) => {
		if (location.origin !== 'null') localStorage.setItem(completedKey, '1');
	}, ONBOARDING_COMPLETED_KEY);
}

async function insideTheTauriApp(page: Page, platform: string) {
	await pastTheFirstRunTour(page);
	await page.addInitScript((shellPlatform) => {
		type ChannelCallback = (message: { message: unknown; index: number }) => void;
		type InvokedArgs = { isAllowed?: boolean; address?: string; onProgress?: { id: number } };
		const choices: boolean[] = [];
		const invocations: { command: string; args: unknown; options: unknown }[] = [];
		const callbacks: ChannelCallback[] = [];
		Reflect.set(window, 'backGestureChoices', choices);
		Reflect.set(window, 'tauriInvocations', invocations);
		Reflect.set(window, 'tauriChannelCallbacks', callbacks);
		Reflect.set(window, 'isTauri', true);
		Reflect.set(window, '__TAURI_OS_PLUGIN_INTERNALS__', { platform: shellPlatform });

		async function downloadInTheApp(address: string, progressChannel: number) {
			const reported: unknown = Reflect.get(window, 'nativeDownloadProgress');
			if (reported) callbacks[progressChannel]?.({ message: reported, index: 0 });
			const answer = await fetch(address);
			if (!answer.ok) throw new Error(`${address} answered ${answer.status}`);
			return { mediaType: answer.headers.get('content-type') ?? 'application/octet-stream' };
		}

		Reflect.set(window, '__TAURI_INTERNALS__', {
			invoke: async (command: string, args: InvokedArgs, options: unknown) => {
				invocations.push({ command, args, options });
				const refused: unknown = Reflect.get(window, 'refusedCommands');
				if (Array.isArray(refused) && refused.includes(command)) throw new Error(`${command} was refused`);
				const refusals: unknown = Reflect.get(window, 'commandRefusals');
				const refusal: unknown = refusals instanceof Map ? refusals.get(command) : undefined;
				if (refusal) throw refusal;
				if (command === 'plugin:back-gesture|apply' && typeof args.isAllowed === 'boolean') choices.push(args.isAllowed);
				if (command === 'plugin:file-download|download' && args.address && args.onProgress) {
					return downloadInTheApp(args.address, args.onProgress.id);
				}
				const answers: unknown = Reflect.get(window, 'commandAnswers');
				return answers instanceof Map ? (answers.get(command) ?? null) : null;
			},
			transformCallback: (callback: ChannelCallback) => callbacks.push(callback) - 1,
			unregisterCallback: () => undefined
		});
	}, platform);
}

export async function insideTheIPhoneApp(page: Page) {
	await insideTheTauriApp(page, 'ios');
}

export async function insideTheAndroidApp(page: Page) {
	await insideTheTauriApp(page, 'android');
}

export async function insideTheMacApp(page: Page) {
	await insideTheTauriApp(page, 'macos');
}

export async function withTheDownloadPlugins(page: Page) {
	await page.addInitScript(() => {
		Object.defineProperty(window, '__INTERNKIM_MEDIA_SAVE__', { value: true });
		Object.defineProperty(window, '__INTERNKIM_SHARE_SHEET__', { value: true });
	});
}

export async function withNativeDownloading(page: Page) {
	await page.addInitScript(() => {
		Object.defineProperty(window, '__INTERNKIM_FILE_DOWNLOAD__', { value: true });
	});
}

export async function withTheSpeechPlugin(page: Page, heard: string) {
	await page.addInitScript((text) => {
		type ChannelCallback = (message: { message: unknown; index: number }) => void;
		type ListenArgs = { onLevel: { id: number }; onWords: { id: number } };
		Object.defineProperty(window, '__INTERNKIM_SPEECH_RECOGNITION__', { value: true });
		const internals = Reflect.get(window, '__TAURI_INTERNALS__');
		const callbacks: ChannelCallback[] = Reflect.get(window, 'tauriChannelCallbacks');
		const answerEverythingElse = internals.invoke;
		let finish = (_heard: { text: string }): void => {};
		internals.invoke = async (command: string, args: ListenArgs, options: unknown) => {
			const answer = await answerEverythingElse(command, args, options);
			if (command === 'plugin:speech-recognition|finish') finish({ text });
			if (command !== 'plugin:speech-recognition|listen') return answer;
			callbacks[args.onLevel.id]?.({ message: { level: 0.5 }, index: 0 });
			callbacks[args.onWords.id]?.({ message: { text }, index: 0 });
			return new Promise((resolve) => (finish = resolve));
		};
	}, heard);
}

export async function reportNativeDownloadProgress(page: Page, progress: { receivedBytes: number; totalBytes: number }) {
	await page.evaluate((reported) => Reflect.set(window, 'nativeDownloadProgress', reported), progress);
}

export async function answerCommandWith(page: Page, command: string, answer: unknown) {
	await page.addInitScript(([answered, given]) => Reflect.set(window, 'commandAnswers', new Map([[answered, given]])), [command, answer] as const);
}

export async function refuseCommandWith(page: Page, command: string, refusal: unknown) {
	await page.evaluate(([refused, answer]) => Reflect.set(window, 'commandRefusals', new Map([[refused, answer]])), [command, refusal] as const);
}

export async function refuseCommand(page: Page, command: string) {
	await page.evaluate((refused) => Reflect.set(window, 'refusedCommands', [refused]), command);
}

export async function lastBackGestureChoice(page: Page): Promise<boolean | null> {
	return page.evaluate(() => (Reflect.get(window, 'backGestureChoices') as boolean[]).at(-1) ?? null);
}

export async function invocationsOf(page: Page, command: string): Promise<unknown[]> {
	return page.evaluate(
		(wanted) =>
			(Reflect.get(window, 'tauriInvocations') as { command: string; args: unknown }[])
				.filter((invocation) => invocation.command === wanted)
				.map((invocation) => invocation.args),
		command
	);
}

export async function tapNotificationOnTheWayBack(page: Page, openPath: string) {
	await expect.poll(() => invocationsOf(page, 'plugin:notifications|set_click_listener_active')).toEqual([{ active: true }]);
	await page.evaluate((path) => {
		type Listening = { command: string; args: { event?: string; handler?: { id: number } } };
		type ChannelCallback = (message: { message: unknown; index: number }) => void;
		const invocations: Listening[] = Reflect.get(window, 'tauriInvocations');
		const callbacks: ChannelCallback[] = Reflect.get(window, 'tauriChannelCallbacks');
		const listening = invocations.find(
			({ command, args }) => command === 'plugin:notifications|register_listener' && args.event === 'notificationClicked'
		);
		const channel = listening?.args.handler?.id;
		if (channel === undefined) throw new Error('the app is not listening for notification taps');
		window.dispatchEvent(new Event('blur'));
		callbacks[channel]?.({ message: { id: -1, data: { openPath: path } }, index: 0 });
		window.dispatchEvent(new Event('focus'));
	}, openPath);
}

export async function tellTheFollowerOf(page: Page, command: string, argument: string) {
	await expect.poll(async () => (await invocationsOf(page, command)).length).toBeGreaterThan(0);
	await page.evaluate(
		([followed, name]) => {
			type Following = { command: string; args: Record<string, { id: number }> };
			type ChannelCallback = (message: { message: unknown; index: number }) => void;
			const invocations: Following[] = Reflect.get(window, 'tauriInvocations');
			const callbacks: ChannelCallback[] = Reflect.get(window, 'tauriChannelCallbacks');
			const channel = invocations.findLast(({ command: invoked }) => invoked === followed)?.args[name]?.id;
			if (channel === undefined) throw new Error(`nothing follows ${followed}`);
			callbacks[channel]?.({ message: null, index: 0 });
		},
		[command, argument] as const
	);
}

export type SentFile = { filename: string; mediaType: string; text: string };

export async function filesSentTo(page: Page, command: string): Promise<SentFile[]> {
	return page.evaluate(async (wanted) => {
		type Invocation = { command: string; args: unknown; options?: { headers?: Record<string, string> } };
		const invocations: Invocation[] = Reflect.get(window, 'tauriInvocations');
		const files = new Map<string, { filename: string; mediaType: string; chunks: Uint8Array<ArrayBuffer>[] }>();
		for (const { command, args, options } of invocations) {
			if (command !== wanted || !(args instanceof Uint8Array)) continue;
			const headers = options?.headers ?? {};
			const transfer = headers.transfer ?? '';
			const file = files.get(transfer) ?? {
				filename: decodeURIComponent(headers.filename ?? ''),
				mediaType: decodeURIComponent(headers['media-type'] ?? ''),
				chunks: []
			};
			file.chunks.push(new Uint8Array(args));
			files.set(transfer, file);
		}
		return Promise.all(
			[...files.values()].map(async ({ filename, mediaType, chunks }) => ({ filename, mediaType, text: await new Blob(chunks).text() }))
		);
	}, command);
}
