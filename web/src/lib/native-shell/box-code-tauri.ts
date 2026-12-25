import { z } from 'zod';
import { boxCodeFailures } from './box-code-failure';
import type { BoxCodeReading, HandedCode } from './box-code';

const failureSchema = z.object({ reason: z.enum(boxCodeFailures) });

export async function readBoxCodeInTauri(addresses: string[], publicKey: string): Promise<BoxCodeReading> {
	const { invoke } = await import('@tauri-apps/api/core');
	try {
		return { code: await invoke<string>('plugin:box-code|read', { addresses, publicKey }) };
	} catch (refusal) {
		const failure = failureSchema.safeParse(refusal);
		if (!failure.success) throw refusal;
		console.warn('the app could not read the box code', refusal);
		return { failure: failure.data.reason };
	}
}

export async function followHandedCodesInTauri(onHanded: (handed: HandedCode) => void): Promise<() => void> {
	const { Channel, invoke } = await import('@tauri-apps/api/core');
	let isStopped = false;
	const takeHandedCode = () => {
		if (isStopped) return;
		invoke<HandedCode | null>('plugin:box-code|take_handed_code').then(
			(handed) => {
				if (handed) onHanded(handed);
			},
			(failure: unknown) => console.warn('the code a box page handed over could not be read', failure)
		);
	};
	await invoke<void>('plugin:box-code|follow_handed_code', { onHanded: new Channel<null>(takeHandedCode) });
	return () => {
		isStopped = true;
	};
}
