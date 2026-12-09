export type VisibleMonthWeeksMeasurement = {
	firstVisibleKey: string;
	lastVisibleKey: string;
	topWeekStartKey: string;
};

export type VisibleWeekOverlap = {
	weekStartKey: string;
	visiblePixels: number;
};

export type WeekRowBox = {
	weekStartKey: string;
	offsetTop: number;
	offsetHeight: number;
};

const topWeekThresholdPixels = 8;
const activeMonthHysteresisRatio = 0.02;

type IndexedWeekBoxes = {
	length: number;
	offsetTopAt: (index: number) => number;
	offsetHeightAt: (index: number) => number;
	weekStartKeyAt: (index: number) => string;
};

function measureVisibleWeeksCore(
	boxes: IndexedWeekBoxes,
	scrollTop: number,
	clientHeight: number
): VisibleMonthWeeksMeasurement {
	const count = boxes.length;
	if (count === 0 || clientHeight <= 0) {
		return { firstVisibleKey: '', lastVisibleKey: '', topWeekStartKey: '' };
	}

	const baseTop = boxes.offsetTopAt(0);
	const viewTop = scrollTop;
	const viewBottom = scrollTop + clientHeight;

	let low = 0;
	let high = count;
	while (low < high) {
		const mid = (low + high) >>> 1;
		const bottom = boxes.offsetTopAt(mid) - baseTop + boxes.offsetHeightAt(mid);
		if (bottom <= viewTop) low = mid + 1;
		else high = mid;
	}

	let firstVisibleKey = '';
	let lastVisibleKey = '';
	let topWeekStartKey = '';

	for (let index = low; index < count; index += 1) {
		const top = boxes.offsetTopAt(index) - baseTop;
		if (top >= viewBottom) break;
		const bottom = top + boxes.offsetHeightAt(index);
		if (bottom <= viewTop) continue;
		const key = boxes.weekStartKeyAt(index);
		if (!key) continue;
		if (!firstVisibleKey) firstVisibleKey = key;
		lastVisibleKey = key;
		if (!topWeekStartKey && bottom > viewTop + topWeekThresholdPixels) {
			topWeekStartKey = key;
		}
	}

	if (!topWeekStartKey && low < count) {
		for (let index = low; index < count; index += 1) {
			const bottom = boxes.offsetTopAt(index) - baseTop + boxes.offsetHeightAt(index);
			if (bottom <= viewTop + topWeekThresholdPixels) continue;
			topWeekStartKey = boxes.weekStartKeyAt(index);
			break;
		}
	}

	return { firstVisibleKey, lastVisibleKey, topWeekStartKey };
}

export function measureVisibleWeekRows(
	rows: ArrayLike<WeekRowBox>,
	scrollTop: number,
	clientHeight: number
): VisibleMonthWeeksMeasurement {
	return measureVisibleWeeksCore(
		{
			length: rows.length,
			offsetTopAt: (index) => rows[index].offsetTop,
			offsetHeightAt: (index) => rows[index].offsetHeight,
			weekStartKeyAt: (index) => rows[index].weekStartKey
		},
		scrollTop,
		clientHeight
	);
}

function measureVisibleWeekOverlapsCore(
	boxes: IndexedWeekBoxes,
	scrollTop: number,
	clientHeight: number
): VisibleWeekOverlap[] {
	const count = boxes.length;
	if (count === 0 || clientHeight <= 0) return [];

	const baseTop = boxes.offsetTopAt(0);
	const viewTop = scrollTop;
	const viewBottom = scrollTop + clientHeight;

	let low = 0;
	let high = count;
	while (low < high) {
		const mid = (low + high) >>> 1;
		const bottom = boxes.offsetTopAt(mid) - baseTop + boxes.offsetHeightAt(mid);
		if (bottom <= viewTop) low = mid + 1;
		else high = mid;
	}

	const overlaps: VisibleWeekOverlap[] = [];
	for (let index = low; index < count; index += 1) {
		const top = boxes.offsetTopAt(index) - baseTop;
		if (top >= viewBottom) break;
		const bottom = top + boxes.offsetHeightAt(index);
		const visiblePixels = Math.min(bottom, viewBottom) - Math.max(top, viewTop);
		if (visiblePixels <= 0) continue;
		const weekStartKey = boxes.weekStartKeyAt(index);
		if (!weekStartKey) continue;
		overlaps.push({ weekStartKey, visiblePixels });
	}
	return overlaps;
}

export function measureVisibleWeekOverlaps(
	rows: ArrayLike<WeekRowBox>,
	scrollTop: number,
	clientHeight: number
): VisibleWeekOverlap[] {
	return measureVisibleWeekOverlapsCore(
		{
			length: rows.length,
			offsetTopAt: (index) => rows[index].offsetTop,
			offsetHeightAt: (index) => rows[index].offsetHeight,
			weekStartKeyAt: (index) => rows[index].weekStartKey
		},
		scrollTop,
		clientHeight
	);
}

export function measureVisibleWeekElementOverlaps(container: HTMLElement): VisibleWeekOverlap[] {
	const children = container.children;
	return measureVisibleWeekOverlapsCore(
		{
			length: children.length,
			offsetTopAt: (index) => (children[index] as HTMLElement).offsetTop,
			offsetHeightAt: (index) => (children[index] as HTMLElement).offsetHeight,
			weekStartKeyAt: (index) => (children[index] as HTMLElement).dataset.weekStart ?? ''
		},
		container.scrollTop,
		container.clientHeight
	);
}

export function dominantVisibleMonth(
	overlaps: readonly VisibleWeekOverlap[],
	weekDaysByStartKey: ReadonlyMap<string, readonly Date[]>,
	currentMonth?: Date
): Date | null {
	const scores = new Map<string, { score: number; month: Date }>();
	for (const overlap of overlaps) {
		if (overlap.visiblePixels <= 0) continue;
		const days = weekDaysByStartKey.get(overlap.weekStartKey);
		if (!days) continue;
		for (const day of days) {
			const key = `${day.getFullYear()}-${day.getMonth()}`;
			const existing = scores.get(key);
			if (existing) {
				existing.score += overlap.visiblePixels;
				continue;
			}
			scores.set(key, {
				score: overlap.visiblePixels,
				month: new Date(day.getFullYear(), day.getMonth(), 1)
			});
		}
	}
	if (scores.size === 0) return null;
	let winner: { score: number; month: Date } | null = null;
	for (const candidate of scores.values()) {
		if (!winner || candidate.score > winner.score) winner = candidate;
	}
	if (!winner) return null;
	if (currentMonth) {
		const currentKey = `${currentMonth.getFullYear()}-${currentMonth.getMonth()}`;
		const currentEntry = scores.get(currentKey);
		if (currentEntry && currentEntry.score >= winner.score * (1 - activeMonthHysteresisRatio)) {
			return currentEntry.month;
		}
	}
	return winner.month;
}

export function measureVisibleWeekElements(container: HTMLElement): VisibleMonthWeeksMeasurement {
	const children = container.children;
	return measureVisibleWeeksCore(
		{
			length: children.length,
			offsetTopAt: (index) => (children[index] as HTMLElement).offsetTop,
			offsetHeightAt: (index) => (children[index] as HTMLElement).offsetHeight,
			weekStartKeyAt: (index) => (children[index] as HTMLElement).dataset.weekStart ?? ''
		},
		container.scrollTop,
		container.clientHeight
	);
}
