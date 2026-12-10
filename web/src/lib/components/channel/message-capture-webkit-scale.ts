function runsOnWebKit(): boolean {
	return 'GestureEvent' in window;
}

function restoreDevicePixelRatio(original: PropertyDescriptor | undefined): void {
	if (original === undefined) {
		Reflect.deleteProperty(window, 'devicePixelRatio');
		return;
	}
	Object.defineProperty(window, 'devicePixelRatio', original);
}

export async function withUnscaledLayoutOnWebKit<Result>(work: () => Promise<Result>): Promise<Result> {
	if (!runsOnWebKit()) return work();
	const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
	Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 1 });
	try {
		return await work();
	} finally {
		restoreDevicePixelRatio(original);
	}
}
