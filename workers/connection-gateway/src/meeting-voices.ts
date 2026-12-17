export type HeardVoice = { key: string; print: number[]; seconds: number; label: string };

export const sameVoiceSimilarity = 0.4;
export const shortestTellingSeconds = 1;

type Cluster = { members: number[]; similarities: Map<number, number> };

export function labelOfNewVoice(heard: HeardVoice[], print: number[], seconds: number): string {
	const labels = labelsInOrder(heard);
	if (labels.length === 0) return labelAt(0);
	const nearest = labels
		.map((label) => ({ label, similarity: averageSimilarity(print, heard.filter((voice) => voice.label === label)) }))
		.reduce((best, candidate) => (candidate.similarity > best.similarity ? candidate : best));
	if (nearest.similarity >= sameVoiceSimilarity || seconds < shortestTellingSeconds) return nearest.label;
	return unusedLabel(labels);
}

export function relabelled(heard: HeardVoice[]): Map<string, string> {
	const telling = heard.filter((voice) => voice.seconds >= shortestTellingSeconds);
	if (telling.length < 2) return new Map();
	const clusters = clustersOf(telling.map((voice) => voice.print));
	const labelOfCluster = labelsKeptFor(clusters, telling);
	const changed = new Map<string, string>();
	clusters.forEach((cluster, clusterIndex) => {
		for (const member of cluster) {
			const voice = telling[member];
			const label = labelOfCluster[clusterIndex];
			if (voice.label !== label) changed.set(voice.key, label);
		}
	});
	return changed;
}

export function labelsInOrder(heard: HeardVoice[]): string[] {
	return [...new Set(heard.map((voice) => voice.label))];
}

function clustersOf(prints: number[][]): number[][] {
	const clusters = new Map<number, Cluster>();
	prints.forEach((print, index) => {
		const similarities = new Map<number, number>();
		prints.forEach((other, otherIndex) => {
			if (otherIndex !== index) similarities.set(otherIndex, similarityOf(print, other));
		});
		clusters.set(index, { members: [index], similarities });
	});
	for (;;) {
		const closest = closestPair(clusters);
		if (closest === null || closest.similarity < sameVoiceSimilarity) break;
		merge(clusters, closest.first, closest.second);
	}
	return [...clusters.values()].map((cluster) => cluster.members);
}

function closestPair(clusters: Map<number, Cluster>): { first: number; second: number; similarity: number } | null {
	let closest: { first: number; second: number; similarity: number } | null = null;
	for (const [first, cluster] of clusters) {
		for (const [second, similarity] of cluster.similarities) {
			if (second <= first) continue;
			if (closest === null || similarity > closest.similarity) closest = { first, second, similarity };
		}
	}
	return closest;
}

function merge(clusters: Map<number, Cluster>, keptID: number, absorbedID: number): void {
	const kept = clusters.get(keptID);
	const absorbed = clusters.get(absorbedID);
	if (!kept || !absorbed) return;
	const keptSize = kept.members.length;
	const absorbedSize = absorbed.members.length;
	clusters.delete(absorbedID);
	kept.members = [...kept.members, ...absorbed.members];
	kept.similarities.delete(absorbedID);
	for (const [otherID, other] of clusters) {
		if (otherID === keptID) continue;
		const merged = ((kept.similarities.get(otherID) ?? 0) * keptSize + (absorbed.similarities.get(otherID) ?? 0) * absorbedSize) / (keptSize + absorbedSize);
		kept.similarities.set(otherID, merged);
		other.similarities.set(keptID, merged);
		other.similarities.delete(absorbedID);
	}
}

function labelsKeptFor(clusters: number[][], voices: HeardVoice[]): string[] {
	const order = clusters.map((_, index) => index).sort((first, second) => clusters[second].length - clusters[first].length);
	const taken = new Set<string>();
	const kept: string[] = new Array(clusters.length).fill('');
	for (const clusterIndex of order) {
		const label = mostCommonFreeLabel(clusters[clusterIndex].map((member) => voices[member].label), taken);
		if (label !== null) {
			kept[clusterIndex] = label;
			taken.add(label);
		}
	}
	for (const clusterIndex of order) {
		if (kept[clusterIndex] !== '') continue;
		kept[clusterIndex] = unusedLabel([...taken, ...voices.map((voice) => voice.label)]);
		taken.add(kept[clusterIndex]);
	}
	return kept;
}

function mostCommonFreeLabel(labels: string[], taken: Set<string>): string | null {
	const counts = new Map<string, number>();
	for (const label of labels) if (!taken.has(label)) counts.set(label, (counts.get(label) ?? 0) + 1);
	let best: string | null = null;
	for (const [label, count] of counts) if (best === null || count > (counts.get(best) ?? 0)) best = label;
	return best;
}

function averageSimilarity(print: number[], voices: HeardVoice[]): number {
	if (voices.length === 0) return -1;
	return voices.reduce((sum, voice) => sum + similarityOf(print, voice.print), 0) / voices.length;
}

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

function unusedLabel(labels: string[]): string {
	const used = new Set(labels);
	for (let index = 0; ; index++) if (!used.has(labelAt(index))) return labelAt(index);
}

function labelAt(index: number): string {
	const letter = String.fromCharCode(65 + (index % 26));
	return index < 26 ? letter : labelAt(Math.floor(index / 26) - 1) + letter;
}
