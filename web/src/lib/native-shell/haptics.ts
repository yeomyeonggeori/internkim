import { playTauriHaptic } from './haptics-tauri';
import { isInsideTauriPhoneShell } from './shell';

export type HapticKind = 'selection' | 'touch' | 'success' | 'failure';

const vibrationPatterns: Record<HapticKind, number | number[]> = {
	selection: 8,
	touch: 12,
	success: [12, 60, 12],
	failure: [24, 60, 24, 60, 24]
};

export function feelHaptic(kind: HapticKind): void {
	if (isInsideTauriPhoneShell()) void playTauriHaptic(kind);
	else globalThis.navigator?.vibrate?.(vibrationPatterns[kind]);
}
