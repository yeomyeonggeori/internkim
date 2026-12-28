export type Point = {
	x: number;
	y: number;
};

export type OutlinePoint = Point & {
	tx: number;
	ty: number;
};

type SpinePlace = OutlinePoint & {
	along: number;
};

type Crossing = {
	index: number;
	near: number;
	along: number;
	x: number;
	y: number;
};

export type LimbSpec = {
	length: number;
	side: number;
	waist: number;
	tip: number;
	web: number;
	joint: number;
	edge: number;
	shown: number;
	outline: OutlinePoint[];
};

export type LimbResult = {
	shape: string;
	halo: string;
};

const SLICES = 8;
const CAP = [-67.5, -45, -22.5, 0, 22.5, 45, 67.5] as const;

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));
const smoothUnit = (value: number): number => {
	const part = clampUnit(value);
	return part * part * (3 - 2 * part);
};

export function within(from: Point, goal: Point, length: number): Point {
	const distance = Math.hypot(goal.x - from.x, goal.y - from.y);
	if (distance === 0 || distance <= length) return goal;
	const part = length / distance;
	return { x: from.x + (goal.x - from.x) * part, y: from.y + (goal.y - from.y) * part };
}

export function smoothed(points: readonly Point[]): string {
	const count = points.length;
	if (count === 0) return '';
	const at = (index: number): Point => points[(index + count) % count];
	let line = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
	for (let index = 0; index < count; index += 1) {
		const a = at(index - 1);
		const b = at(index);
		const c = at(index + 1);
		const d = at(index + 2);
		line += `C${(b.x + (c.x - a.x) / 6).toFixed(1)} ${(b.y + (c.y - a.y) / 6).toFixed(1)} ${(c.x - (d.x - b.x) / 6).toFixed(1)} ${(c.y - (d.y - b.y) / 6).toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
	}
	return `${line}Z`;
}

function spine(from: Point, to: Point, length: number, side: number): SpinePlace[] {
	const dx = to.x - from.x;
	const dy = to.y - from.y;
	const distance = Math.hypot(dx, dy) || 1;
	let nx = -dy / distance;
	let ny = dx / distance;
	if (nx * side + ny * 0.3 < 0) {
		nx = -nx;
		ny = -ny;
	}
	const bow = 0.24 * Math.sqrt(Math.max(0, length * length - distance * distance));
	const places = Array.from({ length: SLICES + 1 }, (_, index) => {
		const part = index / SLICES;
		const bend = 4 * part * (1 - part) * bow;
		const tx = dx + nx * 4 * (1 - 2 * part) * bow;
		const ty = dy + ny * 4 * (1 - 2 * part) * bow;
		const run = Math.hypot(tx, ty) || 1;
		return { x: from.x + dx * part + nx * bend, y: from.y + dy * part + ny * bend, tx: tx / run, ty: ty / run };
	});
	let along = 0;
	return places.map((place, index) => {
		const before = places[Math.max(0, index - 1)];
		along += Math.hypot(place.x - before.x, place.y - before.y);
		return { ...place, along };
	});
}

export function shore(points: readonly Point[]): OutlinePoint[] {
	const count = points.length;
	return points.map((point, index) => {
		const before = points[(index + count - 1) % count];
		const after = points[(index + 1) % count];
		const dx = after.x - before.x;
		const dy = after.y - before.y;
		const run = Math.hypot(dx, dy) || 1;
		return { ...point, tx: dx / run, ty: dy / run };
	});
}

function outside(point: Point, outline: readonly OutlinePoint[]): { far: number; index: number } {
	let best = 0;
	let least = Infinity;
	for (let index = 0; index < outline.length; index += 1) {
		const spot = outline[index];
		const distance = (spot.x - point.x) ** 2 + (spot.y - point.y) ** 2;
		if (distance < least) {
			least = distance;
			best = index;
		}
	}
	const { x, y, tx, ty } = outline[best];
	return { far: (point.x - x) * ty - (point.y - y) * tx, index: best };
}

function leaving(side: readonly Point[], places: readonly SpinePlace[], outline: readonly OutlinePoint[]): Crossing | null {
	let before: { far: number; index: number } | null = null;
	for (let index = 0; index < side.length; index += 1) {
		const here = outside(side[index], outline);
		if (before && before.far <= 0 && here.far > 0) {
			const part = before.far / (before.far - here.far);
			const start = side[index - 1];
			const end = side[index];
			return {
				index,
				near: here.index,
				along: places[index - 1].along + (places[index].along - places[index - 1].along) * part,
				x: start.x + (end.x - start.x) * part,
				y: start.y + (end.y - start.y) * part
			};
		}
		before = here;
	}
	return null;
}

function fillet(
	corner: Crossing,
	side: readonly Point[],
	places: readonly SpinePlace[],
	outline: readonly OutlinePoint[],
	way: number,
	size: number
): string {
	let index = corner.index;
	let walked = Math.hypot(side[index].x - corner.x, side[index].y - corner.y);
	while (index < side.length - 1 && walked < size) {
		index += 1;
		walked += Math.hypot(side[index].x - side[index - 1].x, side[index].y - side[index - 1].y);
	}
	const onLimb = side[index];
	const nx = -places[index].ty * way;
	const ny = places[index].tx * way;
	const before = side[Math.max(0, index - 1)];
	const after = side[Math.min(side.length - 1, index + 1)];
	const run = Math.hypot(after.x - before.x, after.y - before.y) || 1;
	const limbWay = { tx: (after.x - before.x) / run, ty: (after.y - before.y) / run };
	const start = outline[corner.near];
	const step = start.tx * nx + start.ty * ny > 0 ? 1 : -1;
	let spot = corner.near;
	let along = 0;
	let guard = 0;
	while (along < size && guard < outline.length) {
		const next = (spot + step + outline.length) % outline.length;
		along += Math.hypot(outline[next].x - outline[spot].x, outline[next].y - outline[spot].y);
		spot = next;
		guard += 1;
	}
	const onBody = outline[spot];
	const pull = 0.55;
	const first = Math.hypot(onLimb.x - corner.x, onLimb.y - corner.y) * pull;
	const last = Math.hypot(onBody.x - corner.x, onBody.y - corner.y) * pull;
	const text = ([x, y]: readonly [number, number]): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
	const curve: [number, number][] = [
		[onLimb.x, onLimb.y],
		[onLimb.x - limbWay.tx * first, onLimb.y - limbWay.ty * first],
		[onBody.x - onBody.tx * step * last, onBody.y - onBody.ty * step * last],
		[onBody.x, onBody.y]
	];
	const under: [number, number][] = [
		[onBody.x - onBody.ty * 16, onBody.y + onBody.tx * 16],
		[corner.x - nx * 16 - limbWay.tx * 16, corner.y - ny * 16 - limbWay.ty * 16],
		[onLimb.x - nx * 16, onLimb.y - ny * 16]
	];
	if (way < 0) {
		curve.reverse();
		under.reverse();
	}
	return `M${text(curve[0])}C${curve.slice(1).map(text).join(' ')}L${under.map(text).join('L')}Z`;
}

function beside(places: readonly SpinePlace[], widths: readonly number[], way: number): Point[] {
	return places.map(({ x, y, tx, ty }, index) => ({
		x: x - ty * widths[index] * way,
		y: y + tx * widths[index] * way
	}));
}

function skin(places: readonly SpinePlace[], [left, right]: readonly [readonly number[], readonly number[]]): string {
	const round = (place: SpinePlace, first: number, second: number, forward: number): Point[] =>
		CAP.map((angle, index) => {
			const turn = (angle * Math.PI) / 180;
			const radius = first + ((second - first) * (index + 1)) / (CAP.length + 1);
			const ahead = Math.cos(turn) * radius * forward;
			const aside = Math.sin(turn) * radius * forward;
			return {
				x: place.x + place.tx * ahead - place.ty * aside,
				y: place.y + place.ty * ahead + place.tx * aside
			};
		});
	const endIndex = places.length - 1;
	return smoothed([
		...beside(places, left, -1),
		...round(places[endIndex], left[endIndex], right[endIndex], 1),
		...beside(places, right, 1).reverse(),
		...round(places[0], right[0], left[0], -1)
	]);
}

export function limb(from: Point, to: Point, { length, side, waist, tip, web, joint, edge, shown, outline }: LimbSpec): LimbResult {
	const places = spine(from, to, length, side);
	const total = places[places.length - 1].along || 1;
	const widths = places.map(({ along }) => (waist + (tip - waist) * smoothUnit(along / total)) * shown);
	let webs = '';
	const halo = ([-1, 1] as const).map((way) => {
		const line = beside(places, widths, way);
		const corner = leaving(line, places, outline);
		const joined = corner ? 1 - smoothUnit((corner.along - joint - 20) / 50) : 0;
		if (corner && joined > 0.08) {
			webs += fillet(corner, line, places, outline, way, web * joined * shown);
		}
		const start = corner ? joint + (corner.along + 40 - joint) * joined : joint;
		return widths.map((width, index) => width - 10 + (edge + 10) * smoothUnit((places[index].along - start) / 60));
	});
	return { shape: skin(places, [widths, widths]) + webs, halo: skin(places, [halo[0], halo[1]]) };
}
