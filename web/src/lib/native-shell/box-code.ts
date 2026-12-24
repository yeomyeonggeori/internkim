import type { EmptyBox } from '$lib/company/box';
import type { BoxCodeFailure } from './box-code-failure';
import { followHandedCodesInTauri, readBoxCodeInTauri } from './box-code-tauri';
import { isInsideTauriShell } from './shell';

export { boxCodeFailures } from './box-code-failure';
export const boxCodePresenceMarker = '__INTERNKIM_BOX_CODE__';

export type HandedCode = { publicKey: string; code: string };

export type BoxCodeReading = { code: string } | { failure: BoxCodeFailure };

export function appReadsBoxCodes(): boolean {
	return isInsideTauriShell() && boxCodePresenceMarker in window;
}

export function readBoxCode(box: EmptyBox): Promise<BoxCodeReading> {
	return readBoxCodeInTauri(box.pairingPageAddresses, box.publicKey);
}

export async function followCodesHandedToTheApp(onHanded: (handed: HandedCode) => void): Promise<() => void> {
	if (!appReadsBoxCodes()) return () => {};
	let stopped = false;
	await followHandedCodesInTauri((handed) => {
		if (!stopped) onHanded(handed);
	});
	return () => {
		stopped = true;
	};
}
