export const lookingAwayMilliseconds = 60_000;

export type LookingAway = {
	away: () => void;
	back: () => void;
};

export type Sight = {
	readonly visibilityState: DocumentVisibilityState;
	addEventListener(name: 'visibilitychange', listener: () => void): void;
};

export function followLookingAway(
	handlers: LookingAway,
	sight: Sight | undefined = globalThis.document,
	now: () => number = Date.now
): void {
	if (!sight) return;
	let awayTimer: ReturnType<typeof setTimeout> | undefined;
	let hiddenAt: number | undefined;
	let isAway = false;

	const goAway = () => {
		awayTimer = undefined;
		if (isAway) return;
		isAway = true;
		handlers.away();
	};
	const hide = () => {
		hiddenAt ??= now();
		clearTimeout(awayTimer);
		awayTimer = setTimeout(goAway, lookingAwayMilliseconds);
	};
	const show = () => {
		clearTimeout(awayTimer);
		awayTimer = undefined;
		const hiddenFor = hiddenAt === undefined ? 0 : now() - hiddenAt;
		hiddenAt = undefined;
		if (!isAway && hiddenFor < lookingAwayMilliseconds) return;
		goAway();
		isAway = false;
		handlers.back();
	};

	sight.addEventListener('visibilitychange', () => {
		if (sight.visibilityState === 'hidden') hide();
		else show();
	});
	if (sight.visibilityState === 'hidden') hide();
}
