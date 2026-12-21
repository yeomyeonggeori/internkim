import { appUpdatePlatform } from './app-update';

export const lastAppVersionKey = 'internkim.last-app-version';

export type AppVersionMemory = { read: () => string | null; write: (version: string) => void };

export async function tellWhenTheAppWasUpdated(
	platform: string,
	readVersion: () => Promise<string>,
	memory: AppVersionMemory,
	announce: (version: string) => void
): Promise<void> {
	if (platform !== appUpdatePlatform) return;
	const runningVersion = await readVersion();
	const rememberedVersion = memory.read();
	memory.write(runningVersion);
	if (rememberedVersion === null || rememberedVersion === runningVersion) return;
	announce(runningVersion);
}
