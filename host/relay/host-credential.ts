import { stat } from 'node:fs/promises';

export type CredentialEnvironment = {
	AGENT_API_KEY?: string;
	AGENT_API_KEY_PATH?: string;
};

type CachedFile = {
	path: string;
	mtimeMs: number;
	size: number;
	value: string;
};

export type FileMetadata = { mtimeMs: number; size: number };

export function createHostCredentialReader(options: {
	env?: () => CredentialEnvironment;
	statFile?: (path: string) => Promise<FileMetadata>;
	readFile?: (path: string) => Promise<string>;
} = {}): () => Promise<string> {
	const readEnv = options.env ?? (() => process.env);
	const statFile = options.statFile ?? (async (path: string) => {
		const info = await stat(path);
		return { mtimeMs: info.mtimeMs, size: info.size };
	});
	const readFile = options.readFile ?? ((path: string) => Bun.file(path).text());

	let cached: CachedFile | null = null;

	return async () => {
		const env = readEnv();
		const given = env.AGENT_API_KEY?.trim();
		if (given) return given;
		const keptAt = env.AGENT_API_KEY_PATH?.trim();
		if (!keptAt) throw new Error('set AGENT_API_KEY or AGENT_API_KEY_PATH');

		const info = await statFile(keptAt).catch((error) => {
			if (cached?.path === keptAt) cached = null;
			throw error;
		});
		if (cached && cached.path === keptAt && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
			return cached.value;
		}
		const kept = (await readFile(keptAt)).trim();
		if (!kept) {
			if (cached?.path === keptAt) cached = null;
			throw new Error(`${keptAt} holds no company computer credential`);
		}
		cached = { path: keptAt, mtimeMs: info.mtimeMs, size: info.size, value: kept };
		return kept;
	};
}
