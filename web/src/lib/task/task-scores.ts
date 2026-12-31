export const scorePeriodWeights = [1.5, 1.4, 1.3, 1.2, 1.1];
export const scorePeriodCount = scorePeriodWeights.length;

const totalWeight = scorePeriodWeights.reduce((total, weight) => total + weight, 0);

export type ScorePeriod = {
	periodIndex: number;
	completedDistance: number;
	cumulativeAverage: number;
	unitScore: number;
	weight: number;
	weightedScore: number;
};

export function scorePeriodsOf(distances: number[]): ScorePeriod[] {
	const cumulativeAverage = averageOf(distances);
	return scorePeriodWeights.map((weight, periodIndex) => {
		const completedDistance = distances[periodIndex] ?? 0;
		const unitScore = cumulativeAverage === 0 ? 0 : completedDistance / cumulativeAverage;
		return {
			periodIndex,
			completedDistance,
			cumulativeAverage,
			unitScore,
			weight,
			weightedScore: (unitScore * weight * 100) / totalWeight
		};
	});
}

export function scoreOfDistances(distances: number[]): number {
	return scorePeriodsOf(distances).reduce((total, period) => total + period.weightedScore, 0);
}

function averageOf(values: number[]): number {
	if (values.length === 0) return 0;
	return values.reduce((total, value) => total + value, 0) / values.length;
}
