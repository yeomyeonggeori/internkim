import { listenToTauriSafeArea, type SafeArea } from './safe-area-tauri';
import { isInsideTauriShell, shellPlatform } from './shell';

const sides = ['top', 'right', 'bottom', 'left'] as const;

export function followNativeSafeArea(): () => void {
	if (!isInsideTauriShell() || shellPlatform() !== 'android') return () => {};
	const root = document.documentElement;
	let isStopped = false;
	let stopListening = () => {};
	listenToTauriSafeArea((safeArea) => applySafeArea(root, safeArea))
		.then((stop) => {
			stopListening = stop;
			if (isStopped) stop();
		})
		.catch((failure: unknown) => {
			console.warn('the shell safe area could not be followed', failure);
		});
	return () => {
		isStopped = true;
		stopListening();
		forgetSafeArea(root);
	};
}

function applySafeArea(root: HTMLElement, safeArea: SafeArea): void {
	for (const side of sides) root.style.setProperty(`--app-native-safe-${side}`, `${safeArea[side]}px`);
}

function forgetSafeArea(root: HTMLElement): void {
	for (const side of sides) root.style.removeProperty(`--app-native-safe-${side}`);
}
