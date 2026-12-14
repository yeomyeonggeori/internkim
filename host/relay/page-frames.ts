import type { DevtoolsEvent } from './devtools-page';

export type DevtoolsConnection = {
	readonly isOpen: boolean;
	send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;
	onEvent: (listener: (event: DevtoolsEvent) => void) => void;
	whenClosed: (listener: () => void) => void;
	close: () => void;
};

export type Viewport = { width: number; height: number };

export type PageFrame = { image: string; url: string };

export const jpegQuality = 60;

const watchLeaseMilliseconds = 45_000;
const captureDelaysMilliseconds = [80, 500];

export type PageFramesSettings = {
	name: string;
	page: DevtoolsConnection;
	onFrame: (frame: PageFrame) => void;
	whenStopped: () => void;
	lastCommands: string[];
	now: () => number;
	report: (line: string) => void;
};

export class PageFrames {
	private leaseRenewedAt = 0;
	private leaseCheck: ReturnType<typeof setInterval> | null = null;
	private lastImage = '';
	private url = '';
	private isStopped = false;
	private isCapturing = false;

	constructor(private readonly settings: PageFramesSettings) {}

	get isLive(): boolean {
		return !this.isStopped && this.settings.page.isOpen;
	}

	async start(): Promise<void> {
		const { page } = this.settings;
		page.onEvent((event) => this.onPageEvent(event));
		page.whenClosed(() => this.stop());
		if (!page.isOpen) throw new Error('the browser page closed before it could be shown');
		await page.send('Page.enable');
		this.url = await addressOf(page);
		this.leaseCheck = setInterval(() => this.stopWhenNobodyWatches(), watchLeaseMilliseconds / 3);
	}

	renewLease(): void {
		this.leaseRenewedAt = this.settings.now();
	}

	captureSoon(): void {
		for (const delay of captureDelaysMilliseconds) setTimeout(() => this.captureNow(), delay);
	}

	captureNow(): void {
		if (this.isCapturing || !this.isLive) return;
		this.isCapturing = true;
		this.settings.page
			.send('Page.captureScreenshot', { format: 'jpeg', quality: jpegQuality })
			.then((captured) => this.publish(textOf(captured.data)))
			.catch((refusal) => this.settings.report(`${this.settings.name} capture failed: ${String(refusal)}`))
			.finally(() => {
				this.isCapturing = false;
			});
	}

	stop(): void {
		if (this.isStopped) return;
		this.isStopped = true;
		if (this.leaseCheck) clearInterval(this.leaseCheck);
		this.settings.whenStopped();
		const { page, lastCommands } = this.settings;
		if (!page.isOpen) return;
		Promise.allSettled(lastCommands.map((command) => page.send(command))).finally(() => page.close());
	}

	private stopWhenNobodyWatches(): void {
		if (this.settings.now() - this.leaseRenewedAt > watchLeaseMilliseconds) this.stop();
	}

	private onPageEvent(event: DevtoolsEvent): void {
		if (event.method === 'Page.screencastFrame') {
			void this.settings.page.send('Page.screencastFrameAck', { sessionId: event.params.sessionId }).catch(() => undefined);
			this.publish(textOf(event.params.data));
			return;
		}
		if (event.method !== 'Page.frameNavigated') return;
		const frame = recordOf(event.params.frame);
		if (frame.parentId === undefined) this.url = textOf(frame.url);
	}

	private publish(image: string): void {
		if (!image || image === this.lastImage || !this.isLive) return;
		this.lastImage = image;
		this.settings.onFrame({ image, url: this.url });
	}
}

async function addressOf(page: DevtoolsConnection): Promise<string> {
	const evaluated = await page.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true });
	return textOf(recordOf(evaluated.result).value);
}

export function textOf(offered: unknown): string {
	return typeof offered === 'string' ? offered.trim() : '';
}

export function recordOf(offered: unknown): Record<string, unknown> {
	if (typeof offered !== 'object' || offered === null) return {};
	return Object.fromEntries(Object.entries(offered));
}
