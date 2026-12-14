import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { answerTheCompanyComputer, signIn, type Call } from './company-computer-fixture';

const handoffID = 'handoff-sample-1';
const screenPath = '/example-co/handoff/screen';

async function pictureOfAPage(page: Page): Promise<string> {
	return page.evaluate(() => {
		const canvas = document.createElement('canvas');
		[canvas.width, canvas.height] = [1280, 800];
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#ffffff';
		context.fillRect(0, 0, 1280, 800);
		context.fillStyle = '#1f2933';
		context.font = '600 30px sans-serif';
		context.fillText('거래처 포털', 80, 90);
		context.font = '20px sans-serif';
		['주문 번호', '담당자', '배송지'].forEach((label, index) => {
			context.fillText(label, 80, 180 + index * 110);
			context.strokeStyle = '#9aa5b1';
			context.strokeRect(80, 200 + index * 110, 520, 48);
		});
		context.fillStyle = '#1f5fbf';
		context.fillRect(80, 540, 160, 52);
		context.fillStyle = '#ffffff';
		context.fillText('주문 저장', 116, 573);
		return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
	});
}

function tell(socket: WebSocketRoute, event: Record<string, unknown>): void {
	socket.send(JSON.stringify({ kind: 'deliver', event }));
}

async function openTheScreen(page: Page, answer: (call: Call) => { status: number; body: unknown } | null = () => null) {
	const calls: Call[] = [];
	const sockets: WebSocketRoute[] = [];
	await signIn(page);
	await page.goto('about:blank');
	const image = await pictureOfAPage(page);
	await answerTheCompanyComputer(page, calls, (call, socket) => {
		sockets.push(socket);
		const answered = answer(call);
		if (answered) return answered;
		setTimeout(() => tell(socket, { kind: 'browser.screen.frame', image, width: 1280, height: 800, url: 'https://portal.example.com/orders' }), 30);
		return { status: 200, body: { place: 'requester' } };
	});
	await page.goto(screenPath);
	await expect(page.locator('img')).toBeVisible();
	return { calls, tellTheScreen: (event: Record<string, unknown>) => tell(sockets[sockets.length - 1], event) };
}

async function expectTheHighlightAround(page: Page, box: { x: number; y: number; width: number; height: number }): Promise<void> {
	const shown = await page.locator('img').boundingBox();
	if (!shown) throw new Error('the screen has no size');
	const scale = shown.width / 1280;
	await expect
		.poll(async () => {
			const drawn = await page.getByTestId('step-highlight').boundingBox();
			return drawn ? [drawn.x - shown.x, drawn.y - shown.y, drawn.width, drawn.height].map(Math.round) : null;
		})
		.toEqual([box.x * scale - 4, box.y * scale - 4, box.width * scale + 8, box.height * scale + 8].map(Math.round));
}

test('the element the agent uses is outlined where it is, and a reading outlines the whole page', async ({ page }, testInfo) => {
	const { calls, tellTheScreen } = await openTheScreen(page);
	await expect(page.getByText('portal.example.com/orders')).toBeVisible();

	const field = { x: 80, y: 310, width: 520, height: 48 };
	tellTheScreen({ kind: 'browser.screen.step', command: 'fill', box: field, isDone: false });
	await expectTheHighlightAround(page, field);
	await expect(page.getByTestId('step-highlight')).toHaveText('입력하는 중');
	await page.screenshot({ path: testInfo.outputPath('typing.png') });

	tellTheScreen({ kind: 'browser.screen.step', command: 'snapshot', isDone: false });
	await expect(page.getByTestId('step-highlight')).toHaveAttribute('data-scope', 'page');
	await expect(page.getByRole('status').filter({ hasText: '읽는 중' })).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath('reading.png') });

	tellTheScreen({ kind: 'browser.screen.step', command: 'snapshot', isDone: true });
	await expect(page.getByTestId('step-highlight')).toHaveCount(0);

	await page.locator('img').click({ force: true, position: { x: 100, y: 100 } });
	await page.keyboard.type('sample');
	expect(new Set(calls.map((call) => call.capability).filter((capability) => capability.startsWith('person.browser')))).toEqual(new Set(['person.browser.screen.watch']));
});

test('taking over opens the same browser to use, and handing it back returns to watching', async ({ page }, testInfo) => {
	let isTaken = false;
	const { calls } = await openTheScreen(page, (call) => {
		if (call.capability === 'person.browser.screen.take_over') {
			isTaken = true;
			return { status: 200, body: { place: 'requester', handoffID } };
		}
		if (call.capability === 'person.browser.handoff.finish') {
			isTaken = false;
			return { status: 200, body: { status: 'done' } };
		}
		if (call.capability === 'person.browser.screen.watch' && isTaken) return { status: 200, body: { handoffID } };
		if (call.capability !== 'person.browser.handoff.watch') return null;
		const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
		return { status: 200, body: { handoffID, isTakenOver: true, signInOrigin: 'https://portal.example.com', expiresAt } };
	});

	await page.getByRole('button', { name: '직접 하기' }).click();
	await expect(page).toHaveURL(new RegExp(`/handoff/${handoffID}$`));
	await expect(page.getByText('김인턴이 기다리고 있어요. 끝나면 돌려주세요.')).toBeVisible();
	await expect(page.getByRole('button', { name: '그만두기' })).toHaveCount(0);
	await page.screenshot({ path: testInfo.outputPath('taken.png') });

	await page.getByRole('button', { name: '돌려주기' }).click();
	await expect(page).toHaveURL(new RegExp(`${screenPath}$`));
	await expect(page.locator('img')).toBeVisible();
	expect(calls.find((call) => call.capability === 'person.browser.handoff.finish')?.body).toEqual({ handoffID, outcome: 'done' });
});

test('a browser that closes is said to be closed, and one opened again is shown without asking', async ({ page }, testInfo) => {
	let isOpen = true;
	const { tellTheScreen } = await openTheScreen(page, () => (isOpen ? null : { status: 404, body: { error: 'no browser' } }));

	isOpen = false;
	tellTheScreen({ kind: 'browser.screen.closed' });
	await expect(page.getByText('열려 있는 브라우저가 없어요')).toBeVisible();
	await page.screenshot({ path: testInfo.outputPath('closed.png') });

	isOpen = true;
	await expect(page.locator('img')).toBeVisible({ timeout: 8_000 });
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });

	test('the highlight keeps to its element, its name inside the screen', async ({ page }, testInfo) => {
		const { tellTheScreen } = await openTheScreen(page);
		const button = { x: 80, y: 540, width: 160, height: 52 };

		tellTheScreen({ kind: 'browser.screen.step', command: 'click', box: button, isDone: false });

		await expectTheHighlightAround(page, button);
		await page.screenshot({ path: testInfo.outputPath('phone.png') });
	});
});
