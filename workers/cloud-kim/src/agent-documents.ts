import { agentPlaces } from './agent-daemon';

export const agentAddress = 'http://127.0.0.1:8080';

const modelTiers = ['xlow', 'low', 'medium', 'high', 'xhigh', 'max'];
const modelAddress = 'http://model.internal';

export function runtimeDocumentOf(store: { address: string; contentKey: string }): object {
	const model = { endpoint: `${modelAddress}/v1`, model: 'unset', fallbackModels: [] };
	return {
		baseURL: agentAddress,
		database: {
			driver: 'postgres',
			connectionString: verifiedAddressOf(store.address),
			migrationDirectoryPath: agentPlaces.migrations,
			maxOpenConnections: 3,
			contentKey: store.contentKey,
			loginPath: agentPlaces.login
		},
		languageModel: {
			tiers: Object.fromEntries(modelTiers.map((tier) => [tier, [model]])),
			embedding: { endpoint: `${modelAddress}/v1`, model: 'unset' },
			decision: { endpoint: `${modelAddress}/decisions`, model: 'unset' }
		},
		agent: { intake: { enabled: true, executionMode: 'remote' }, defaultEffortLevel: 'standard' },
		connectors: {},
		logging: { directoryPath: agentPlaces.logs, retentionDays: 1 },
		terminal: {
			mode: 'native',
			workspaceRootPath: agentPlaces.workspace,
			timeoutSecond: 120,
			outputMaxBytes: 32_768,
			sessionMaxCount: 4,
			allowNetwork: true
		},
		scheduler: { retentionCheckIntervalMinute: 60, taskSchedulePollIntervalSecond: 30 }
	};
}

export function policyDocumentOf(company: { name: string }): object {
	return { company: { name: company.name }, retention: { rawEventDays: 60 } };
}

function verifiedAddressOf(address: string): string {
	const verified = new URL(address);
	verified.searchParams.set('sslmode', 'verify-full');
	verified.searchParams.set('sslrootcert', agentPlaces.databaseAuthority);
	verified.searchParams.set('default_query_exec_mode', 'cache_describe');
	return verified.href;
}
