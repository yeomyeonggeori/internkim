export type TileLayout = { columns: number; tileWidth: number };

const tileAspectRatio = 16 / 9;

export function tileLayoutOf(count: number, width: number, height: number, gap: number): TileLayout {
	const tileCount = Math.max(count, 1);
	const tileWidthFor = (columns: number): number => {
		const rows = Math.ceil(tileCount / columns);
		const widthPerColumn = (width - gap * (columns - 1)) / columns;
		const widthPerRow = ((height - gap * (rows - 1)) / rows) * tileAspectRatio;
		return Math.max(0, Math.floor(Math.min(widthPerColumn, widthPerRow)));
	};
	return Array.from({ length: tileCount }, (_, index) => index + 1)
		.map((columns) => ({ columns, tileWidth: tileWidthFor(columns) }))
		.reduce((best, candidate) => (candidate.tileWidth > best.tileWidth ? candidate : best));
}
