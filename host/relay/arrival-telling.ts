import type { ArrivedMessage } from './arrived';

export type ArrivalTellerDependencies = {
	memberIDsOf: (externalIDs: string[]) => Promise<Map<string, string>>;
	tellBrowsers: (conversationID: string, messageID: string, audienceMemberIDs: string[]) => void;
	tellThoseAddressed: (arrived: ArrivedMessage) => Promise<number>;
	report: (line: string) => void;
};

export function arrivalTeller(dependencies: ArrivalTellerDependencies): (arrived: ArrivedMessage) => Promise<number> {
	async function showToBrowsers(arrived: ArrivedMessage): Promise<void> {
		const audience = await audienceOf(arrived);
		if (audience.length === 0) return;
		dependencies.tellBrowsers(arrived.conversationID, arrived.messageID, audience);
	}

	async function audienceOf(arrived: ArrivedMessage): Promise<string[]> {
		const externalIDs = [...new Set([...arrived.recipientExternalIDs, arrived.authorExternalID])];
		const found = await dependencies.memberIDsOf(externalIDs);
		return [...new Set(found.values())];
	}

	return async (arrived) => {
		const [, told] = await Promise.all([
			showToBrowsers(arrived).catch((error: unknown) => dependencies.report(`arrival not shown: ${messageOf(error)}`)),
			dependencies.tellThoseAddressed(arrived).catch((error: unknown) => {
				dependencies.report(`arrival not told: ${messageOf(error)}`);
				return 0;
			})
		]);
		return told;
	};
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
