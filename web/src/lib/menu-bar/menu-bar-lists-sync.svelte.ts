import { goto } from '$app/navigation';
import { companyTimeZone } from '$lib/company/company-settings';
import { ensureAgentConversation } from '$lib/components/channel/channel-api';
import { createPageText } from '$lib/i18n/page-text.svelte';
import { isAgentDirectMessage } from '$lib/messenger/agent-direct-message';
import { bareIDOf } from '$lib/messenger/agent-work';
import { conversationList } from '$lib/messenger/conversation-list.svelte';
import { messengerUnread } from '$lib/messenger/unread-total.svelte';
import {
	emptyMenuBarLists,
	menuBarIconEvent,
	menuBarOpenEvent,
	menuBarOpenOf,
	menuBarSectionsEvent,
	menuBarStopEvent,
	menuBarStopOf,
	sendToMenuBar,
	type MenuBarIcon,
	type MenuBarListEvents,
	type MenuBarSections
} from '$lib/native-shell/menu-bar-lists';
import { menuBarStateRequestedEvent } from '$lib/native-shell/menu-bar';
import { deviceTimeZone } from '$lib/time';
import { taskStatusLabel } from '../../routes/task/task-options';
import { taskText } from '../../routes/task/text';
import { fetchTaskDetail, type TaskEvent } from '../../routes/runs/runs-api';
import { menuBarAgentRuns } from './agent-runs.svelte';
import { menuBarLandingPathOf } from './agent-run-landing';
import { menuBarOpeningOf } from './menu-bar-open';
import { menuBarListsOf, nothingListed, type MenuBarLists } from './menu-bar-sections';
import { menuBarWork } from './my-work-read';
import { stopRun } from './stop-run';
import { menuBarText } from './text';
import { menuBarEvents } from './upcoming-events-read';

export type MenuBarListsPlace = { workspaceScope: string; companySlug: string };

const clockTickMilliseconds = 30_000;

const readRunEvents = (taskRunID: string): Promise<TaskEvent[]> => fetchTaskDetail(taskRunID).then((detail) => detail.taskEvents);

const readAgentConversationID = (): Promise<string | null> => {
	const listed = conversationList.conversations.find(isAgentDirectMessage)?.id;
	if (listed) return Promise.resolve(bareIDOf(listed));
	return ensureAgentConversation().then((id) => (id ? bareIDOf(id) : null));
};

export function keepMenuBarListsInStep(events: MenuBarListEvents, place: MenuBarListsPlace): () => void {
	const text = createPageText(menuBarText);
	const taskWords = createPageText(taskText);
	let lists: MenuBarLists = { sections: [], listed: nothingListed };
	let sentSections = '';
	let sentIcon = '';
	let now = $state(new Date());
	let timeZone = $state(deviceTimeZone());
	let isStopped = false;
	let latestOpenRequest = 0;

	const sendSections = (sections: MenuBarSections, isForced = false): void => {
		const written = JSON.stringify(sections);
		if (written === sentSections && !isForced) return;
		sentSections = written;
		sendToMenuBar(events, menuBarSectionsEvent, sections);
	};
	const sendIcon = (icon: MenuBarIcon, isForced = false): void => {
		const written = JSON.stringify(icon);
		if (written === sentIcon && !isForced) return;
		sentIcon = written;
		sendToMenuBar(events, menuBarIconEvent, icon);
	};
	const iconNow = (): MenuBarIcon => ({ hasUnread: messengerUnread.total > 0 });

	messengerUnread.follow();
	const stopRuns = menuBarAgentRuns.follow();
	void menuBarWork.read();
	void menuBarEvents.read();
	companyTimeZone().then(
		(found) => (timeZone = found),
		(failure: unknown) => console.warn('the menu bar reads days in the device time zone because the company one did not load', failure)
	);
	const ticker = setInterval(() => (now = new Date()), clockTickMilliseconds);
	const stopEffects = $effect.root(() => {
		$effect(() => {
			lists = menuBarListsOf(
				{
					now,
					timeZone,
					runs: { state: menuBarAgentRuns.state, rows: menuBarAgentRuns.rowsAt(now) },
					work: { state: menuBarWork.state, tasks: menuBarWork.items },
					events: { state: menuBarEvents.state, events: menuBarEvents.items }
				},
				{ text, taskStatusLabelOf: (status) => taskStatusLabel(taskWords, status) }
			);
			sendSections({ sections: lists.sections });
		});
		$effect(() => sendIcon(iconNow()));
	});

	const answerStateRequest = (): void => {
		sendSections({ sections: lists.sections }, true);
		sendIcon(iconNow(), true);
		void menuBarWork.read();
		void menuBarEvents.read();
		void menuBarAgentRuns.read();
	};
	const open = (payload: unknown): void => {
		const request = menuBarOpenOf(payload);
		if (!request) {
			console.warn('the menu bar asked to open something the page cannot read', { payload });
			return;
		}
		const opening = menuBarOpeningOf(request, lists.listed, place.companySlug);
		latestOpenRequest += 1;
		const openRequest = latestOpenRequest;
		menuBarLandingPathOf(opening, place.companySlug, readRunEvents, readAgentConversationID)
			.then((path) => {
				if (isStopped || openRequest !== latestOpenRequest) return;
				return goto(path);
			})
			.catch((failure: unknown) => console.warn('the page did not open what the menu bar asked for', failure));
	};

	const stop = (payload: unknown): void => {
		const request = menuBarStopOf(payload);
		if (!request) {
			console.warn('the menu bar asked to stop something the page cannot read', { payload });
			return;
		}
		stopRun(request.rowID)
			.then(() => menuBarAgentRuns.read())
			.catch((failure: unknown) => console.warn('the run the menu bar asked to stop was not stopped', failure));
	};

	const stopListening: (() => void)[] = [];
	const hear = (event: string, handler: (payload: unknown) => void): void => {
		events.listen(event, handler).then(
			(stop) => {
				if (isStopped) stop();
				else stopListening.push(stop);
			},
			(failure: unknown) => console.warn('the menu bar lists cannot hear the app', { event, failure })
		);
	};
	hear(menuBarStateRequestedEvent, answerStateRequest);
	hear(menuBarOpenEvent, open);
	hear(menuBarStopEvent, stop);

	return () => {
		isStopped = true;
		stopListening.forEach((stop) => stop());
		stopEffects();
		clearInterval(ticker);
		stopRuns();
		menuBarWork.forget();
		menuBarEvents.forget();
		emptyMenuBarLists(events);
	};
}
