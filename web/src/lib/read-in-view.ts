export type ReadInView<Item> = {
	scope: string;
	items: readonly Item[];
};

export const nothingReadInView: ReadInView<never> = { scope: '', items: [] };

export function readInViewKeyedBy<Item>(keyOf: (item: Item) => string) {
	function itemsIn(readInView: ReadInView<Item>, scope: string): readonly Item[] {
		return readInView.scope === scope ? readInView.items : [];
	}

	function keep(readInView: ReadInView<Item>, scope: string, item: Item): ReadInView<Item> {
		const key = keyOf(item);
		const kept = itemsIn(readInView, scope).filter((candidate) => keyOf(candidate) !== key);
		return { scope, items: [...kept, item] };
	}

	function release(readInView: ReadInView<Item>, key: string): ReadInView<Item> {
		const items = readInView.items.filter((candidate) => keyOf(candidate) !== key);
		if (items.length === readInView.items.length) return readInView;
		return { scope: readInView.scope, items };
	}

	function forgetOutside(readInView: ReadInView<Item>, scope: string): ReadInView<Item> {
		return readInView.scope === scope ? readInView : nothingReadInView;
	}

	function shownIn(readInView: ReadInView<Item>, scope: string, items: readonly Item[], isUnread: (item: Item) => boolean): Item[] {
		const keptKeys = new Set(itemsIn(readInView, scope).map(keyOf));
		return items.filter((item) => isUnread(item) || keptKeys.has(keyOf(item)));
	}

	return { itemsIn, keep, release, forgetOutside, shownIn };
}
