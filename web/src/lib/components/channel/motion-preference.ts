export function easingToken(name: '--ease-out-strong' | '--ease-in-out'): string {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function isMotionReduced(): boolean {
	return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
