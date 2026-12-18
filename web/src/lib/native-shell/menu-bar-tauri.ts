import { emit, listen } from '@tauri-apps/api/event';
import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
import { readHostWhileItMayBeAway } from '$lib/host/host-update-client';
import { appUpdatePlatform } from './app-update';
import {
	answerMenuBar,
	menuBarAttendanceOf,
	type MenuBarAsk,
	type MenuBarAttendance,
	type MenuBarClock,
	type MenuBarState
} from './menu-bar';
import { shellPlatform } from './shell';
import { goto } from '$app/navigation';
import { page as currentPage } from '$app/state';
import { companyPathOf, companySlugOf } from '$lib/company-path';
import { askTheAgent, type Question } from '$lib/voice/ask-the-agent';
import { agentConversation } from '$lib/voice/agent-conversation';
import { readSpeechStatus } from '$lib/voice/speech';
import { speechPlayback } from '$lib/voice/speech-playback.svelte';
import { bytesOfBase64 } from '$lib/voice/wav';

export async function answerMenuBarFromThisPage(): Promise<() => void> {
	if (shellPlatform() !== appUpdatePlatform) return () => {};
	return answerMenuBar(
		{
			listen: (event, handler) => listen<unknown>(event, (message) => handler(message.payload)),
			emit
		},
		{ readState: readMenuBarState, clock: clockFromMenuBar, ask: askFromMenuBar }
	);
}

async function readMenuBarState(): Promise<MenuBarState> {
	const [hostVersion, attendance, speechReadiness] = await Promise.allSettled([
		readInstalledHostVersion(),
		readAttendance(),
		readSpeechReadiness()
	]);
	return {
		hostVersion: settledOrNull(hostVersion, 'host version'),
		attendance: settledOrNull(attendance, 'attendance'),
		speechReadiness: settledOrNull(speechReadiness, 'speech readiness')
	};
}

function settledOrNull<Value>(result: PromiseSettledResult<Value | null>, what: string): Value | null {
	if (result.status === 'fulfilled') return result.value;
	console.warn(`the menu bar shows no ${what}`, result.reason);
	return null;
}

async function readInstalledHostVersion(): Promise<string | null> {
	const reading = await readHostWhileItMayBeAway();
	return reading.isAnswered ? reading.version.installedVersion : null;
}

async function readAttendance(): Promise<MenuBarAttendance | null> {
	await myAttendanceToday.load();
	return menuBarAttendanceOf(myAttendanceToday, new Date());
}

function clockFromMenuBar(request: MenuBarClock): Promise<void> {
	return myAttendanceToday.clock(request.kind, request.locationID);
}

async function readSpeechReadiness(): Promise<number | null> {
	const status = await readSpeechStatus();
	if (status.state === 'failed') return null;
	return status.state === 'ready' ? 1 : status.fraction;
}

async function askFromMenuBar(asked: MenuBarAsk): Promise<void> {
	const answer = await askTheAgent(questionOf(asked), agentConversation);
	const messenger = companyPathOf(companySlugOf(currentPage.url.pathname), '/messenger');
	await goto(`${messenger}?channel=${encodeURIComponent(answer.channelID)}`);
	void speechPlayback.speak(answer.messageID, answer.text);
}

function questionOf(asked: MenuBarAsk): Question {
	if (asked.kind === 'text') return asked;
	return { kind: 'recording', recording: new Blob([bytesOfBase64(asked.recording.contentBase64)], { type: 'audio/wav' }) };
}
