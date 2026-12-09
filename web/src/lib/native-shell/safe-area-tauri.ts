export type SafeArea = { top: number; right: number; bottom: number; left: number };

export async function listenToTauriSafeArea(onChange: (safeArea: SafeArea) => void): Promise<() => void> {
	const { addPluginListener, invoke } = await import('@tauri-apps/api/core');
	const listener = await addPluginListener<SafeArea>('keyboard', 'insets', onChange);
	onChange(await invoke<SafeArea>('plugin:keyboard|system_insets'));
	return () => void listener.unregister();
}
