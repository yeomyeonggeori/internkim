import { companyTimeZone } from '$lib/company/company-settings';
import { everyPageOf } from '$lib/record/every-page';
import { dayIn, instantOfDayEnd } from '$lib/time';
import { ListedRead } from './listed-read.svelte';
import { remainingEventsOf, type TodayEvent } from './today-events';

type EventListPage = { events: TodayEvent[]; nextCursor?: string };

async function readTodayEvents(): Promise<TodayEvent[]> {
	const now = new Date();
	const timeZone = await companyTimeZone();
	const pages = await everyPageOf<EventListPage>('event_list', {
		startsAt: now.toISOString(),
		endsAt: instantOfDayEnd(timeZone, dayIn(timeZone, now))
	});
	return remainingEventsOf(pages.flatMap((page) => page.events), now);
}

export const menuBarEvents = new ListedRead(readTodayEvents, 'the events left today');
