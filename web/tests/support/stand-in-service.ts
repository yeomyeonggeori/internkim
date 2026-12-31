import { createMockFetch } from '../unit/test-fetch';

export type StandInAnswer = (request: Request) => Response | undefined | Promise<Response | undefined>;

export async function whileAnswering<Answer>(standIn: StandInAnswer, work: () => Promise<Answer>): Promise<Answer> {
	const reachesTheNetwork = globalThis.fetch;
	globalThis.fetch = createMockFetch(async (input, options) => {
		const answered = await standIn(new Request(input, options));
		return answered ?? reachesTheNetwork(input, options);
	});
	try {
		return await work();
	} finally {
		globalThis.fetch = reachesTheNetwork;
	}
}
