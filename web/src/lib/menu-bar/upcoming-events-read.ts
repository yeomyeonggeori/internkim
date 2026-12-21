import { companyTimeZone } from '$lib/company/company-settings';
import { everyPageOf } from '$lib/record/every-page';
import { dayIn, instantOfDayEnd, shiftDay } from '$lib/time';
import { ListedRead } from './listed-read.svelte';
import { remainingEventsOf, upcomingDaysShown, type UpcomingEvent } from './upcoming-events';

type EventListPage = { events: UpcomingEvent[]; nextCursor?: string };

async function readUpcomingEvents(): Promise<UpcomingEvent[]> {
	const now = new Date();
	const timeZone = await companyTimeZone();
	const lastDay = shiftDay(dayIn(timeZone, now), upcomingDaysShown - 1);
	const pages = await everyPageOf<EventListPage>('event_list', {
		startsAt: now.toISOString(),
		endsAt: instantOfDayEnd(timeZone, lastDay)
	});
	return remainingEventsOf(pages.flatMap((page) => page.events), now, timeZone);
}

export const menuBarEvents = new ListedRead(readUpcomingEvents, 'the upcoming events');
