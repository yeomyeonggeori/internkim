import type { DevtoolsCommand } from './browser-handoff-input';
import type { DevtoolsEvent } from './devtools-page';
import { jpegQuality, PageFrames, recordOf, textOf, type DevtoolsConnection, type PageFrame, type Viewport } from './page-frames';

export const handoffFrameEventKind = 'browser.handoff.frame';
export const handoffTroubleEventKind = 'browser.handoff.trouble';

export const defaultViewport: Viewport = { width: 1280, height: 800 };
const smallestViewportSide = 240;
const largestViewportSide = 2560;
const fieldReadingGapMilliseconds = 1_000;
const troubleReportGapMilliseconds = 5_000;

export type HandoffStreamSettings = {
	handoffID: string;
	memberID: string;
	page: DevtoolsConnection;
	deliver: (event: Record<string, unknown>, memberID: string) => void;
	now: () => number;
	report: (line: string) => void;
};

export class HandoffStream {
	readonly memberID: string;
	readonly page: DevtoolsConnection;
	readonly frames: PageFrames;
	viewport: Viewport = defaultViewport;
	private watchedAt: Viewport = defaultViewport;
	private layingOut: Promise<void> = Promise.resolve();
	private shown: PageFrame = { image: '', url: '' };
	private fields: FieldBox[] = [];
	private isReadingFields = false;
	private fieldsReadAt = 0;
	private fieldReading: ReturnType<typeof setTimeout> | null = null;
	private commandsWaiting: DevtoolsCommand[] = [];
	private isDispatching = false;
	private troubleReportedAt = 0;

	constructor(private readonly settings: HandoffStreamSettings) {
		this.memberID = settings.memberID;
		this.page = settings.page;
		this.frames = new PageFrames({
			name: `browser handoff ${settings.handoffID}`,
			page: settings.page,
			onFrame: (frame) => this.show(frame),
			whenStopped: () => this.forgetWhatWaits(),
			lastCommands: ['Page.stopScreencast', 'Emulation.clearDeviceMetricsOverride'],
			now: settings.now,
			report: settings.report
		});
	}

	get isLive(): boolean {
		return this.frames.isLive;
	}

	async start(viewport: Viewport): Promise<void> {
		this.page.onEvent((event) => this.onPageEvent(event));
		await this.frames.start();
		this.watchedAt = viewport;
		await this.layOut();
	}

	async resize(viewport: Viewport): Promise<void> {
		if (viewport.width === this.watchedAt.width && viewport.height === this.watchedAt.height) return;
		this.watchedAt = viewport;
		await this.layOut();
	}

	private layOut(): Promise<void> {
		const laidOut = this.layingOut.then(() => this.showAt(this.watchedAt));
		this.layingOut = laidOut.catch(() => undefined);
		return laidOut;
	}

	private async showAt(viewport: Viewport): Promise<void> {
		if (!this.isLive) return;
		await this.page.send('Page.stopScreencast');
		await this.layOutAt(viewport);
		const fitted = fittedTo(await widthTheContentNeeds(this.page), viewport);
		if (fitted.width !== viewport.width) await this.layOutAt(fitted);
		await this.page.send('Page.startScreencast', { format: 'jpeg', quality: jpegQuality, maxWidth: fitted.width, maxHeight: fitted.height });
	}

	private async layOutAt(viewport: Viewport): Promise<void> {
		this.viewport = viewport;
		await this.page.send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 1, mobile: false });
		// Moli 1.1.31 measures a page at its earlier size until it draws the new one.
		await this.page.send('Page.captureScreenshot', { format: 'jpeg', quality: jpegQuality });
	}

	private async fitAgain(): Promise<void> {
		await this.layOut();
		this.frames.captureNow();
	}

	take(commands: DevtoolsCommand[]): void {
		this.commandsWaiting = commands.reduce(withWaitingCommand, this.commandsWaiting);
		void this.dispatchWhatWaits();
	}

	private async dispatchWhatWaits(): Promise<void> {
		if (this.isDispatching) return;
		this.isDispatching = true;
		while (this.isLive) {
			const command = this.commandsWaiting.shift();
			if (!command) break;
			await this.page.send(command.method, command.params).catch((refusal) => this.tellOfTrouble(command, refusal));
		}
		this.isDispatching = false;
		this.frames.captureSoon();
	}

	private tellOfTrouble(command: DevtoolsCommand, refusal: unknown): void {
		const reason = refusal instanceof Error ? refusal.message : String(refusal);
		this.settings.report(`browser handoff ${this.settings.handoffID} could not apply ${command.method}: ${reason}`);
		if (this.settings.now() - this.troubleReportedAt < troubleReportGapMilliseconds) return;
		this.troubleReportedAt = this.settings.now();
		this.settings.deliver({ kind: handoffTroubleEventKind, handoffID: this.settings.handoffID, reason }, this.memberID);
	}

	private forgetWhatWaits(): void {
		if (this.fieldReading) clearTimeout(this.fieldReading);
		this.commandsWaiting = [];
	}

	private onPageEvent(event: DevtoolsEvent): void {
		if (event.method !== 'Page.loadEventFired') return;
		void this.fitAgain().catch((refusal) => this.settings.report(`browser handoff ${this.settings.handoffID} could not fit the page: ${String(refusal)}`));
	}

	private show(frame: PageFrame): void {
		this.shown = frame;
		this.deliverFrame();
		this.refreshFields();
	}

	private deliverFrame(): void {
		this.settings.deliver(
			{ kind: handoffFrameEventKind, handoffID: this.settings.handoffID, ...this.shown, ...this.viewport, fields: this.fields },
			this.memberID
		);
	}

	private refreshFields(): void {
		if (this.isReadingFields || this.fieldReading || !this.isLive) return;
		const wait = this.fieldsReadAt + fieldReadingGapMilliseconds - this.settings.now();
		if (wait > 0) {
			this.fieldReading = setTimeout(() => {
				this.fieldReading = null;
				this.refreshFields();
			}, wait);
			return;
		}
		this.fieldsReadAt = this.settings.now();
		this.isReadingFields = true;
		editableFieldsOn(this.page)
			.then((fields) => {
				if (haveSameFields(fields, this.fields) || !this.isLive) return;
				this.fields = fields;
				this.deliverFrame();
			})
			.catch((refusal) => this.settings.report(`browser handoff ${this.settings.handoffID} could not find the fields: ${String(refusal)}`))
			.finally(() => {
				this.isReadingFields = false;
			});
	}
}

const widestFittedPage = 1280;
const contentWidthExpression = `Math.max(
	document.documentElement.scrollWidth,
	...[...document.querySelectorAll('iframe')].filter((frame) => frame.checkVisibility()).map((frame) => frame.getBoundingClientRect().right)
)`;

async function widthTheContentNeeds(page: DevtoolsConnection): Promise<number> {
	const evaluated = await page.send('Runtime.evaluate', { expression: contentWidthExpression, returnByValue: true });
	const { value } = recordOf(evaluated.result);
	return typeof value === 'number' ? Math.ceil(value) : 0;
}

function fittedTo(contentWidth: number, viewport: Viewport): Viewport {
	const width = Math.max(viewport.width, Math.min(contentWidth, widestFittedPage));
	return { width, height: Math.round((viewport.height * width) / viewport.width) };
}

function withWaitingCommand(waiting: DevtoolsCommand[], command: DevtoolsCommand): DevtoolsCommand[] {
	const last = waiting.at(-1);
	if (last && isHover(last) && isHover(command)) return [...waiting.slice(0, -1), command];
	return [...waiting, command];
}

function isHover(command: DevtoolsCommand): boolean {
	return command.method === 'Input.dispatchMouseEvent' && command.params.type === 'mouseMoved' && command.params.button === 'none';
}

export type FieldBox = [x: number, y: number, width: number, height: number];

const typableInputTypes = ['text', 'search', 'email', 'url', 'tel', 'password', 'number'];
const largestFieldCount = 50;
const fieldWorldName = 'internkim-handoff';
const editableFieldsExpression = `JSON.stringify(
	[...document.querySelectorAll('input, textarea, [contenteditable]:not([contenteditable="false"])')]
		.filter((element) => !element.disabled && !element.readOnly)
		.filter((element) => element.tagName !== 'INPUT' || ${JSON.stringify(typableInputTypes)}.includes(element.type))
		.filter((element) => !element.checkVisibility || element.checkVisibility({ visibilityProperty: true }))
		.map((element) => element.getBoundingClientRect())
		.filter((box) => box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth)
		.slice(0, ${largestFieldCount})
		.map((box) => [box.left, box.top, box.width, box.height].map(Math.round))
)`;

async function editableFieldsOn(page: DevtoolsConnection): Promise<FieldBox[]> {
	const { frameTree } = await page.send('Page.getFrameTree');
	const framed = await Promise.all(childFrameIDsIn(frameTree).map((frameID) => editableFieldsInFrame(page, frameID).catch(() => [])));
	return [...(await editableFieldsIn(page)), ...framed.flat()].slice(0, largestFieldCount);
}

async function editableFieldsIn(page: DevtoolsConnection, contextId?: number): Promise<FieldBox[]> {
	const evaluated = await page.send('Runtime.evaluate', {
		expression: editableFieldsExpression,
		returnByValue: true,
		...(contextId === undefined ? {} : { contextId })
	});
	const value = recordOf(evaluated.result).value;
	return typeof value === 'string' ? fieldBoxesOf(JSON.parse(value)) : [];
}

async function editableFieldsInFrame(page: DevtoolsConnection, frameID: string): Promise<FieldBox[]> {
	const { backendNodeId } = await page.send('DOM.getFrameOwner', { frameId: frameID });
	const { model } = await page.send('DOM.getBoxModel', { backendNodeId });
	const { executionContextId } = await page.send('Page.createIsolatedWorld', { frameId: frameID, worldName: fieldWorldName });
	const [left, top, right, , , bottom]: unknown[] = listOf(recordOf(model).content);
	if (typeof executionContextId !== 'number') return [];
	if (typeof left !== 'number' || typeof top !== 'number' || typeof right !== 'number' || typeof bottom !== 'number') return [];
	const fields = await editableFieldsIn(page, executionContextId);
	return fields.flatMap(([x, y, width, height]): FieldBox[] => {
		const shownWidth = Math.min(width, right - left - x);
		const shownHeight = Math.min(height, bottom - top - y);
		return shownWidth > 0 && shownHeight > 0 ? [[Math.round(left + x), Math.round(top + y), shownWidth, shownHeight]] : [];
	});
}

function childFrameIDsIn(frameTree: unknown): string[] {
	return listOf(recordOf(frameTree).childFrames).flatMap((child) => {
		const id = textOf(recordOf(recordOf(child).frame).id);
		return [...(id ? [id] : []), ...childFrameIDsIn(child)];
	});
}

function listOf(offered: unknown): unknown[] {
	return Array.isArray(offered) ? offered : [];
}

function fieldBoxesOf(offered: unknown): FieldBox[] {
	if (!Array.isArray(offered)) return [];
	return offered.flatMap((box: unknown): FieldBox[] => {
		if (!Array.isArray(box) || box.length !== 4) return [];
		const [x, y, width, height]: unknown[] = box;
		if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number') return [];
		return [[x, y, width, height]];
	});
}

function haveSameFields(first: FieldBox[], second: FieldBox[]): boolean {
	return JSON.stringify(first) === JSON.stringify(second);
}

export function readViewport(offered: unknown): Viewport | null {
	const held = recordOf(offered);
	if (typeof held.width !== 'number' || typeof held.height !== 'number') return null;
	if (!Number.isFinite(held.width) || !Number.isFinite(held.height)) return null;
	return { width: viewportSideOf(held.width), height: viewportSideOf(held.height) };
}

function viewportSideOf(offered: number): number {
	return Math.min(Math.max(Math.round(offered), smallestViewportSide), largestViewportSide);
}
