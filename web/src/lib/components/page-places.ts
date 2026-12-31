export type PagePlaces<Place> = { views: readonly string[]; places: readonly (Place | undefined)[] };

export function placesOn<Place>(views: readonly string[], previous: PagePlaces<Place>, leave: () => Place): PagePlaces<Place> {
	const firstChanged = views.findIndex((view, depth) => view !== previous.views[depth]);
	const keptCount = firstChanged === -1 ? views.length : firstChanged;
	if (keptCount === previous.views.length && keptCount === views.length) return previous;
	const deepest = previous.views.length - 1;
	const placeOf = (depth: number) => (depth === deepest ? leave() : previous.places[depth]);
	return { views, places: views.map((_, depth) => (depth < keptCount ? placeOf(depth) : undefined)) };
}
