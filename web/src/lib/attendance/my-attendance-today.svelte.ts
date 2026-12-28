import { toast } from 'svelte-sonner';
import { userFacingFailure } from '$lib/user-facing-failure';
import { isPlainShortcut } from '$lib/keyboard-shortcut';
import { createPageText } from '$lib/i18n/page-text.svelte';
import { attendanceText } from '../../routes/attendance/text';
import { forgetStoredAttendanceToday, readStoredAttendanceToday, storeAttendanceToday } from './my-attendance-today-cache';
import { ToolRefused } from '$lib/public-api-call';
import type { AttendanceWriteEvent } from './attendance-write';
import type {
	AttendanceEvent,
	AttendanceKind,
	AttendanceSummary
} from '../../routes/attendance/attendance-context.svelte';
import { computeDayEvents, statusForDay } from '../../routes/attendance/shared/attendance-aggregation';
import { clockInNobodyClosed } from '../../routes/attendance/shared/attendance-work-segments';
import { createLazyModule } from '$lib/lazy';
import {
	todayDateInTimeZone
} from '../../routes/attendance/shared/attendance-date';

const currentAttendanceModule = createLazyModule(() => import('./supabase-current-attendance'));
const attendanceAPIModule = createLazyModule(() => import('../../routes/attendance/attendance-api'));
const supabaseAttendanceModule = createLazyModule(() => import('./supabase-attendance'));
const hapticsModule = createLazyModule(() => import('$lib/native-shell/haptics'));
const lockScreenModule = createLazyModule(() => import('$lib/widget/attendance-lock-screen'));

function feelSuccessHaptic(): void {
	if (typeof window === 'undefined' || !(window as { isTauri?: boolean }).isTauri) return;
	void hapticsModule
		.load()
		.then(({ feelHaptic }) => feelHaptic('success'))
		.catch(() => undefined);
}

const menuShortcutCode = 'Period';
const ownStateFreshForMilliseconds = 15000;
const text = createPageText(attendanceText);

export type PendingClockIn = {
	locationID: string;
	confirmedEarlyReturn: boolean;
};

export type PendingEarlyReturn = {
	locationID: string;
};

class MyAttendanceToday {
	summary = $state<AttendanceSummary | null>(null);
	loadFailure = $state<string>('');
	clockFailure = $state<string>('');
	isMenuOpen = $state(false);
	isSubmitting = $state(false);
	isLoading = $state(false);
	isShowingStored = $state(false);
	pendingClockIn = $state<PendingClockIn | undefined>();
	pendingEarlyReturn = $state<PendingEarlyReturn | undefined>();
	private storageScope = '';
	private clockEventHandler: ((event: AttendanceWriteEvent) => void) | undefined;
	private clockMutationHandler: (() => void) | undefined;
	private stateListeners = new Set<() => void>();
	private clockMutationSequence = 0;
	private authorityGeneration = 0;
	private loadPromise: Promise<AttendanceSummary | null> | undefined;
	private loadedAt = $state(Number.NEGATIVE_INFINITY);
	private hasFreshRead = false;

	private today = $derived(todayDateInTimeZone(this.summary?.timeZone, this.currentServerTime()));
	private myEvents = $derived(
		(this.summary?.events ?? []).filter((event) => event.email === this.summary?.currentUserEmail)
	);
	private myAbsences = $derived(
		(this.summary?.absences ?? []).filter(
			(absence) => absence.email === this.summary?.currentUserEmail
		)
	);

	day = $derived(computeDayEvents(this.today, this.myEvents, { currentDate: this.today }));
	status = $derived(statusForDay(this.today, this.myEvents, this.myAbsences, this.today));
	activeLeave = $derived(this.summary?.activeLeave);
	locations = $derived(this.summary?.locations ?? []);
	activeSegment = $derived(this.day.activeSegment);
	currentLocationID = $derived(this.activeSegment?.locationID ?? '');
	nextKind = $derived<AttendanceKind>(
		this.activeLeave ? 'clock_in' : this.status === 'working' ? 'clock_out' : 'clock_in'
	);
	// The record refuses a clock-in while an earlier one is still open, and that
	// one is invisible here once its day has passed. Clocking in has to close it
	// first, so the screen has to know it is there.
	clockInNobodyClosed = $derived.by(() => {
		if (this.nextKind !== 'clock_in') return undefined;
		const stillOpen = clockInNobodyClosed(this.myEvents);
		return stillOpen && stillOpen.localDate < this.today ? stillOpen : undefined;
	});

	setClockEventHandler = (handler: ((event: AttendanceWriteEvent) => void) | undefined) => {
		this.clockEventHandler = handler;
	};

	setClockMutationHandler = (handler: (() => void) | undefined) => {
		this.clockMutationHandler = handler;
	};

	subscribeState = (listener: () => void): (() => void) => {
		this.stateListeners.add(listener);
		return () => {
			this.stateListeners.delete(listener);
		};
	};

	private notifyStateListeners = (): void => {
		for (const listener of this.stateListeners) listener();
	};

	clear = (): void => {
		this.authorityGeneration += 1;
		this.invalidateRead();
		this.summary = null;
		this.loadFailure = '';
		this.clockFailure = '';
		this.isSubmitting = false;
		this.isLoading = false;
		this.isShowingStored = false;
		this.pendingClockIn = undefined;
		this.pendingEarlyReturn = undefined;
		this.storageScope = '';
		this.loadedAt = Number.NEGATIVE_INFINITY;
		this.notifyStateListeners();
	};

	showStored = (scope: string): void => {
		this.storageScope = scope;
		if (this.summary) return;
		const stored = readStoredAttendanceToday(scope);
		const storedServerTime = Date.parse(stored?.summary.serverTime ?? '');
		if (!stored || !Number.isFinite(storedServerTime)) return;
		const serverTimeNow = storedServerTime + Date.now() - stored.savedAt;
		this.summary = { ...stored.summary, serverTime: new Date(serverTimeNow).toISOString() };
		this.loadedAt = performance.now();
		this.isShowingStored = true;
	};

	refresh = (): Promise<AttendanceSummary | null> => {
		this.invalidateRead();
		return this.load(true);
	};

	private invalidateRead(): void {
		this.clockMutationSequence += 1;
		this.loadPromise = undefined;
		this.isLoading = false;
		this.hasFreshRead = false;
	}

	load = (force = false): Promise<AttendanceSummary | null> => {
		if (this.loadPromise) return this.loadPromise;
		if (!force && this.isFresh()) return Promise.resolve(this.summary);
		const loadPromise = this.loadFromServer();
		const trackedLoad = loadPromise.finally(() => {
			if (this.loadPromise === trackedLoad) this.loadPromise = undefined;
		});
		this.loadPromise = trackedLoad;
		return trackedLoad;
	};

	private currentServerTime(): Date {
		const serverTime = Date.parse(this.summary?.serverTime ?? '');
		if (!Number.isFinite(serverTime)) return new Date();
		return new Date(serverTime + performance.now() - this.loadedAt);
	}

	private isFresh(): boolean {
		const summary = this.summary;
		if (!this.hasFreshRead || !summary?.serverTime || performance.now() - this.loadedAt >= ownStateFreshForMilliseconds) return false;
		return todayDateInTimeZone(summary.timeZone, this.currentServerTime()) === todayDateInTimeZone(summary.timeZone, new Date(summary.serverTime));
	}

	private loadFromServer = async (): Promise<AttendanceSummary | null> => {
		const loadSequence = this.clockMutationSequence;
		this.isLoading = true;
		this.loadFailure = '';
		try {
			const { supabaseCurrentAttendance } = await currentAttendanceModule.load();
			if (loadSequence !== this.clockMutationSequence) return this.summary;
			const summary = await supabaseCurrentAttendance();
			if (loadSequence !== this.clockMutationSequence) return this.summary;
			this.summary = summary;
			this.loadedAt = performance.now();
			this.hasFreshRead = true;
			this.isShowingStored = false;
			this.loadFailure = '';
			storeAttendanceToday(this.storageScope, summary);
			this.notifyStateListeners();
		} catch (failure) {
			if (loadSequence !== this.clockMutationSequence) return this.summary;
			if (failure instanceof ToolRefused && [401, 403].includes(failure.status)) {
				this.summary = null;
				this.isShowingStored = false;
				forgetStoredAttendanceToday();
				this.notifyStateListeners();
			}
			this.hasFreshRead = false;
			this.loadFailure = userFacingFailure('own attendance failed to load', failure, { failed: text.loadFailed });
		} finally {
			if (loadSequence === this.clockMutationSequence) this.isLoading = false;
		}
		return this.summary;
	};

	clock = async (kind: AttendanceKind, locationID: string, confirmedEarlyReturn = false) => {
		if (this.isSubmitting || this.isShowingStored) return;
		if (kind === 'clock_in' && this.activeLeave && !confirmedEarlyReturn) {
			this.pendingEarlyReturn = { locationID };
			return;
		}
		if (kind === 'clock_in' && this.clockInNobodyClosed) {
			this.pendingClockIn = { locationID, confirmedEarlyReturn };
			return;
		}
		const authorityGeneration = this.authorityGeneration;
		this.isSubmitting = true;
		this.clockFailure = '';
		try {
			const { toggleAttendanceOnServer } = await attendanceAPIModule.load();
			if (authorityGeneration !== this.authorityGeneration) return;
			const result = await toggleAttendanceOnServer(kind, locationID, confirmedEarlyReturn);
			if (authorityGeneration !== this.authorityGeneration) return;
			this.invalidateRead();
			if (result?.event) {
				const { attendanceEventFromClock } = await supabaseAttendanceModule.load();
				if (authorityGeneration !== this.authorityGeneration) return;
				if (this.applyClockEvent(result.event, attendanceEventFromClock)) {
					this.clockEventHandler?.(result.event);
				} else {
					await this.load(true);
				}
			} else {
				await this.load(true);
			}
			if (authorityGeneration !== this.authorityGeneration) return;
			this.clockMutationHandler?.();
			feelSuccessHaptic();
			toast.success(result?.removed ? this.takenBackClockMessage(kind) : this.recordedClockMessage(kind));
			if (kind === 'clock_in') {
				const { lockScreenRefusesTheClock } = await lockScreenModule.load();
				if (authorityGeneration !== this.authorityGeneration) return;
				if (await lockScreenRefusesTheClock()) toast.info(text.lockScreenOff);
			}
		} catch (failure) {
			if (authorityGeneration !== this.authorityGeneration) return;
			this.clockFailure = userFacingFailure('clock action failed', failure, { failed: text.clockFailed });
			toast.error(this.clockFailure);
			throw failure;
		} finally {
			if (authorityGeneration === this.authorityGeneration) this.isSubmitting = false;
		}
	};

	private applyClockEvent = (
		event: AttendanceWriteEvent,
		attendanceEventFromClock: (event: AttendanceWriteEvent, email: string, timeZone: string) => AttendanceEvent
	): boolean => {
		const summary = this.summary;
		if (!summary || event.personID !== summary.currentMemberID) return false;
		if (summary.events.some((candidate) => candidate.id === event.id)) return true;
		const attendanceEvent = attendanceEventFromClock(event, summary.currentUserEmail, summary.timeZone);
		summary.events = [...summary.events, attendanceEvent].sort((left, right) =>
			left.occurredAt.localeCompare(right.occurredAt)
		);
		if (attendanceEvent.localDate === todayDateInTimeZone(summary.timeZone)) {
			summary.todayStatus = event.kind === 'clock_in' ? 'working' : 'done';
		}
		this.notifyStateListeners();
		return true;
	};

	cancelPendingEarlyReturn = () => {
		this.pendingEarlyReturn = undefined;
	};

	confirmEarlyReturn = async () => {
		const pending = this.pendingEarlyReturn;
		if (!pending || this.isSubmitting || this.isShowingStored) return;
		this.pendingEarlyReturn = undefined;
		await this.clock('clock_in', pending.locationID, true);
	};

	// Closing the older day and clocking in are one act to the person doing it,
	// so a clock-in that never got its clock-out cannot leave them recorded as
	// still at work yesterday. The close goes first: the record refuses today's
	// clock-in until it lands.
	cancelPendingClockIn = () => {
		this.pendingClockIn = undefined;
	};

	closeAndClockIn = async (clockOutTime: string, locationID: string, confirmedEarlyReturn = false) => {
		const stillOpen = this.clockInNobodyClosed;
		if (!stillOpen || this.isSubmitting || this.isShowingStored) return;
		const authorityGeneration = this.authorityGeneration;
		this.isSubmitting = true;
		this.clockFailure = '';
		try {
			const { addAttendanceEvent, toggleAttendanceOnServer } = await attendanceAPIModule.load();
			if (authorityGeneration !== this.authorityGeneration) return;
			await addAttendanceEvent({
				email: this.summary?.currentUserEmail ?? '',
				kind: 'clock_out',
				localDate: stillOpen.localDate,
				localTime: clockOutTime,
				locationID: '',
				reason: text.clockOutNobodyRecordedReason
			});
			if (authorityGeneration !== this.authorityGeneration) return;
			this.pendingClockIn = undefined;
			this.clockMutationHandler?.();
			await this.refresh();
			if (authorityGeneration !== this.authorityGeneration) return;
			await toggleAttendanceOnServer('clock_in', locationID, confirmedEarlyReturn);
			if (authorityGeneration !== this.authorityGeneration) return;
			this.clockMutationHandler?.();
			await this.refresh();
			if (authorityGeneration !== this.authorityGeneration) return;
			feelSuccessHaptic();
			toast.success(this.recordedClockMessage('clock_in'));
		} catch (failure) {
			if (authorityGeneration !== this.authorityGeneration) return;
			this.clockFailure = userFacingFailure('clock action failed', failure, { failed: text.clockFailed });
			toast.error(this.clockFailure);
			throw failure;
		} finally {
			if (authorityGeneration === this.authorityGeneration) this.isSubmitting = false;
		}
	};

	private takenBackClockMessage = (kind: AttendanceKind): string =>
		kind === 'clock_out' ? text.clockInTakenBack : text.clockOutTakenBack;

	private recordedClockMessage = (kind: AttendanceKind): string => {
		if (kind === 'clock_out') return text.clockedOut;
		const locationName = this.locations.find(
			(location) => location.id === this.currentLocationID
		)?.name;
		if (!locationName) return text.clockedIn;
		return text.clockedInAtTemplate.replace('{location}', locationName);
	};

	handleShortcut = (event: KeyboardEvent) => {
		if (this.isMenuOpen || !isPlainShortcut(event, menuShortcutCode)) return;
		event.preventDefault();
		this.isMenuOpen = true;
	};
}

export const myAttendanceToday = new MyAttendanceToday();
