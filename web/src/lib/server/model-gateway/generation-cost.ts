import { z } from 'zod';

const generationURL = 'https://openrouter.ai/api/v1/generation';
const pausesBeforeEachLookup = [2_000, 2_000, 3_000, 3_000, 4_000, 4_000, 4_000];

const recordedGenerationSchema = z.object({ data: z.object({ total_cost: z.number() }) });

export type GenerationCost = (generationID: string) => Promise<number | null>;

export type Pause = (milliseconds: number) => Promise<void>;

export function openRouterGenerationCost(openRouterKey: string, pause: Pause = paused): GenerationCost {
	return async (generationID) => {
		for (const milliseconds of pausesBeforeEachLookup) {
			await pause(milliseconds);
			const cost = await recordedCostOf(generationID, openRouterKey);
			if (cost !== null) return cost;
		}
		return null;
	};
}

async function recordedCostOf(generationID: string, openRouterKey: string): Promise<number | null> {
	const response = await fetch(`${generationURL}?id=${encodeURIComponent(generationID)}`, {
		headers: { Authorization: `Bearer ${openRouterKey}` }
	});
	if (!response.ok) return null;
	const recorded = recordedGenerationSchema.safeParse(await response.json());
	return recorded.success ? recorded.data.data.total_cost : null;
}

function paused(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
