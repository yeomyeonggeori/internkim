export async function followWidgetTapsInTauri(onOpened: (path: string | null) => void): Promise<void> {
	const { Channel, invoke } = await import('@tauri-apps/api/core');
	const takeOpenedPage = () => {
		invoke<string | null>('plugin:attendance-widget|take_opened_page').then(onOpened, (failure: unknown) =>
			console.warn('the page a widget tap asked for could not be read', failure)
		);
	};
	await invoke<void>('plugin:attendance-widget|follow_opened_page', { onOpened: new Channel<null>(takeOpenedPage) });
}
