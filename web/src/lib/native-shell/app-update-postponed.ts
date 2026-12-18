import type { AvailableAppUpdate } from './app-update';

export function offeredAppUpdateOf(available: AvailableAppUpdate | null, postponedVersion: string | null): AvailableAppUpdate | null {
	if (!available || available.version === postponedVersion) return null;
	return available;
}
