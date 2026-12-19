import type { Locale } from '$lib/i18n/locale';
import type { DesktopAnswer, DesktopControlPlugin, DesktopControlState, DesktopWork, HandoffFinishing } from './desktop-control';

const changedEvent = 'desktop-control://changed';
const handoffFinishingEvent = 'handoff-bar://finish';

export async function tauriDesktopControl(): Promise<DesktopControlPlugin> {
	const { invoke } = await import('@tauri-apps/api/core');
	const { listen } = await import('@tauri-apps/api/event');
	return {
		state: async () => desktopControlStateOf(await invoke<unknown>('plugin:desktop-control|state')),
		allow: async (language: Locale) => desktopControlStateOf(await invoke<unknown>('plugin:desktop-control|allow', { language })),
		askOnce: async (language: Locale) => desktopControlStateOf(await invoke<unknown>('plugin:desktop-control|ask_once', { language })),
		disallow: async () => desktopControlStateOf(await invoke<unknown>('plugin:desktop-control|disallow')),
		run: async (work: DesktopWork) =>
			desktopAnswerOf(await invoke<unknown>('plugin:desktop-control|run', { program: work.program, arguments: work.arguments, text: work.text })),
		answer: (needs, work) => invoke<unknown>('plugin:desktop-control|answer', { needs, work }),
		openPermissionGuide: async () => desktopAnswerOf(await invoke<unknown>('plugin:desktop-control|open_permission_guide')),
		onChanged: (listener) =>
			listen<unknown>(changedEvent, (event) => {
				const isAllowed = recordOf(event.payload)?.is_allowed;
				if (typeof isAllowed === 'boolean') listener(isAllowed);
			}),
		onHandoffFinishing: (listener) =>
			listen<unknown>(handoffFinishingEvent, (event) => {
				const finishing = handoffFinishingOf(event.payload);
				if (finishing) listener(finishing);
			})
	};
}

export function handoffFinishingOf(value: unknown): HandoffFinishing | null {
	const record = recordOf(value);
	const handoffID = record?.handoff_id;
	const outcome = record?.outcome;
	if (typeof handoffID !== 'string' || handoffID === '') return null;
	if (outcome !== 'done' && outcome !== 'abandoned') return null;
	return { handoffID, outcome };
}

function recordOf(value: unknown): Record<string, unknown> | null {
	if (typeof value !== 'object' || value === null) return null;
	return { ...value };
}

export function desktopControlStateOf(value: unknown): DesktopControlState {
	const record = recordOf(value);
	return { isAllowed: record?.is_allowed === true, accessibility: accessibilityOf(record?.permissions), runs: stringsOf(record?.runs) };
}

function stringsOf(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function accessibilityOf(permissions: unknown): string | null {
	const accessibility = recordOf(recordOf(recordOf(permissions)?.data)?.accessibility);
	return typeof accessibility?.state === 'string' ? accessibility.state : null;
}

export function desktopAnswerOf(value: unknown): DesktopAnswer {
	const record = recordOf(value);
	if (typeof record?.output === 'string' && typeof record.usage === 'string') return { output: record.output, usage: record.usage };
	if (typeof record?.output === 'string') return { output: record.output };
	if (typeof record?.refusal === 'string') return { refusal: record.refusal };
	return { refusal: 'the desktop-control plugin answered neither an output nor a refusal' };
}
