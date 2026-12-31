export type PagePlaces = { views: readonly string[]; tops: readonly number[] };

export const noPlaces: PagePlaces = { views: [], tops: [] };

export function placesOn(views: readonly string[], previous: PagePlaces, leftAt: number): PagePlaces {
	const firstChanged = views.findIndex((view, depth) => view !== previous.views[depth]);
	const keptCount = firstChanged === -1 ? views.length : firstChanged;
	if (keptCount === previous.views.length && keptCount === views.length) return previous;
	const deepest = previous.views.length - 1;
	const topOf = (depth: number) => (depth === deepest ? leftAt : previous.tops[depth]);
	return { views, tops: views.map((_, depth) => (depth < keptCount ? topOf(depth) : 0)) };
}
