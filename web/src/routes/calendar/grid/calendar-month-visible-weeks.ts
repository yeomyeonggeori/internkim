export type VisibleMonthWeeksMeasurement = {
	firstVisibleKey: string;
	lastVisibleKey: string;
	topWeekStartKey: string;
};

export type WeekRowBox = {
	weekStartKey: string;
	offsetTop: number;
	offsetHeight: number;
};

const topWeekThresholdPixels = 8;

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
