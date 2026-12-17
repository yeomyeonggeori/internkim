export const sameVoiceSimilarity = 0.4;

export function similarityOf(first: number[], second: number[]): number {
	let product = 0;
	let firstSquared = 0;
	let secondSquared = 0;
	for (let index = 0; index < first.length; index++) {
		product += first[index] * (second[index] ?? 0);
		firstSquared += first[index] * first[index];
		secondSquared += (second[index] ?? 0) * (second[index] ?? 0);
	}
	const norms = Math.sqrt(firstSquared) * Math.sqrt(secondSquared);
	return norms === 0 ? 0 : product / norms;
}
