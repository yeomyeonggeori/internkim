import type { Locator } from '@playwright/test';

const stillLongEnoughNotToFlickMilliseconds = 120;

export async function holdSwipe(start: Locator, fromClientX: number, toClientX: number): Promise<{ letGo: () => Promise<void> }> {
	const pointer = (types: string[], clientX: number) =>
		start.evaluate((element, event) => {
			const clientY = element.getBoundingClientRect().top + 4;
			for (const type of event.types)
				element.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: event.clientX, clientY, bubbles: true }));
		}, { types, clientX });
	await pointer(['pointerdown'], fromClientX);
	await pointer(['pointermove'], fromClientX + 40);
	await pointer(['pointermove'], toClientX);
	return {
		letGo: async () => {
			await start.page().waitForTimeout(stillLongEnoughNotToFlickMilliseconds);
			await pointer(['pointermove', 'pointerup'], toClientX);
		}
	};
}
