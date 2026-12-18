export type AvailableAppUpdate = { version: string; install: () => Promise<void> };

export type AppUpdatePlugin = { check: () => Promise<AvailableAppUpdate | null>; relaunch: () => Promise<void> };

export type AppUpdateOutcome = 'installed' | 'failed' | 'nothing-to-install';

export type AppUpdateCheckOutcome = 'available' | 'current' | 'unreachable' | 'installing';

export type AppUpdateNotice = {
	current: () => void;
	unreachable: () => void;
	installing: (version: string) => void;
	alreadyInstalling: (version: string) => void;
	installed: (version: string) => void;
	failed: () => void;
};

export type AppUpdateState = { available: AvailableAppUpdate | null; isInstalling: boolean };

export type AppUpdater = {
	watch: (platform: string, loadPlugin: () => Promise<AppUpdatePlugin>, shownOn: EventTarget) => () => void;
	check: (loadPlugin: () => Promise<AppUpdatePlugin>) => Promise<AppUpdateCheckOutcome>;
	install: () => Promise<AppUpdateOutcome>;
	relaunch: () => Promise<void>;
	updateWhenAsked: (loadPlugin: () => Promise<AppUpdatePlugin>, notice: AppUpdateNotice) => Promise<void>;
};

export const appUpdatePlatform = 'macos';

export const appUpdateCheckMilliseconds = 6 * 60 * 60 * 1000;

export const appUpdateRecheckWhenShownMilliseconds = 60 * 1000;

export function appUpdaterOf(state: AppUpdateState): AppUpdater {
	let plugin: AppUpdatePlugin | null = null;

	async function ask(asked: AppUpdatePlugin): Promise<AppUpdateCheckOutcome> {
		try {
			state.available = await asked.check();
		} catch (failure) {
			console.warn('the app could not ask whether a newer one exists', { failure });
			return 'unreachable';
		}
		return state.available ? 'available' : 'current';
	}

	async function check(loadPlugin: () => Promise<AppUpdatePlugin>): Promise<AppUpdateCheckOutcome> {
		if (state.isInstalling) return 'installing';
		try {
			plugin ??= await loadPlugin();
		} catch (failure) {
			console.warn('the app could not reach its updater', { failure });
			return 'unreachable';
		}
		return ask(plugin);
	}

	function watch(platform: string, loadPlugin: () => Promise<AppUpdatePlugin>, shownOn: EventTarget): () => void {
		if (platform !== appUpdatePlatform) return () => {};
		let lastAsked = 0;
		const askNow = () => {
			lastAsked = Date.now();
			void check(loadPlugin);
		};
		const askWhenShown = () => {
			if (Date.now() - lastAsked >= appUpdateRecheckWhenShownMilliseconds) askNow();
		};
		askNow();
		const timer = setInterval(askNow, appUpdateCheckMilliseconds);
		shownOn.addEventListener('focus', askWhenShown);
		return () => {
			clearInterval(timer);
			shownOn.removeEventListener('focus', askWhenShown);
		};
	}

	async function install(): Promise<AppUpdateOutcome> {
		const installer = plugin;
		if (!installer || state.isInstalling) return 'nothing-to-install';
		state.isInstalling = true;
		try {
			await ask(installer);
		} finally {
			state.isInstalling = false;
		}
		return installAvailable();
	}

	async function installAvailable(): Promise<AppUpdateOutcome> {
		const update = state.available;
		const installer = plugin;
		if (!update || !installer || state.isInstalling) return 'nothing-to-install';
		state.isInstalling = true;
		try {
			await update.install();
			return 'installed';
		} catch (failure) {
			console.warn('the app update was not installed', { version: update.version, failure });
			await ask(installer);
			return 'failed';
		} finally {
			state.isInstalling = false;
		}
	}

	async function updateWhenAsked(loadPlugin: () => Promise<AppUpdatePlugin>, notice: AppUpdateNotice): Promise<void> {
		const found = await check(loadPlugin);
		const update = state.available;
		if (found === 'unreachable') return notice.unreachable();
		if (found === 'current' || !update) return notice.current();
		if (found === 'installing') return notice.alreadyInstalling(update.version);
		notice.installing(update.version);
		const outcome = await installAvailable();
		if (outcome === 'installed') notice.installed(update.version);
		if (outcome === 'failed') notice.failed();
	}

	async function relaunch(): Promise<void> {
		if (!plugin) throw new Error('the app cannot relaunch before its updater has been loaded by a check');
		await plugin.relaunch();
	}

	return { watch, check, install, relaunch, updateWhenAsked };
}
