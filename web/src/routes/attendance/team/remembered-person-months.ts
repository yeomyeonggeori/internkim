import { createScopedCache } from '$lib/cache/scoped-cache';
import type { AttendanceSummary } from '../attendance-context.svelte';
import type { AttendanceServerClock } from '../shared/attendance-server-clock';

export type PersonMonth = { summary: AttendanceSummary; serverClock: AttendanceServerClock | null };

export const rememberedPersonMonths = createScopedCache<PersonMonth>({ maxEntries: 24 });
