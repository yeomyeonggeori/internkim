import { expect, test } from '@playwright/test';

test.use({ locale: 'ko-KR', javaScriptEnabled: false });

for (const { path, title } of [
	{ path: '/', title: '김인턴 · AI 동료와 쓰는 작은 회사의 백오피스' },
	{ path: '/example-co/handoff/handoff-1', title: '여기서 이어서 하기 · 김인턴' },
	{ path: '/oauth/callback', title: '계정 연결 · 김인턴' }
]) {
	test(`a link to ${path} is previewed with a title and one picture that loads from the same site`, async ({ page, request, baseURL }) => {
		await page.goto(path);
		const picture = page.locator('meta[property="og:image"]');

		await expect(page).toHaveTitle(title);
		await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute('content', '김인턴');
		await expect(picture).toHaveCount(1);
		const address = (await picture.getAttribute('content')) ?? '';
		expect(new URL(address).origin).toBe(new URL(baseURL ?? '').origin);
		const loaded = await request.get(address);
		expect(loaded.headers()['content-type']).toBe('image/png');
		expect(pixelSizeOf(await loaded.body())).toEqual(await statedSizeOf(page));
	});
}

function pixelSizeOf(png: Buffer): { width: number; height: number } {
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

async function statedSizeOf(page: import('@playwright/test').Page): Promise<{ width: number; height: number }> {
	const stated = async (side: string) => Number(await page.locator(`meta[property="og:image:${side}"]`).getAttribute('content'));
	return { width: await stated('width'), height: await stated('height') };
}
