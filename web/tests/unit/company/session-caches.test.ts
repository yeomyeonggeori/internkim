import { afterAll, afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test';

const publicAPICall = { ...(await import('../../../src/lib/public-api-call')) };

let timeZoneAnswer = 'Asia/Seoul';
let peopleAnswer = [{ personID: 'member-1', name: '이샘플', email: 'sample@example.com' }];
let settingsCalls = 0;
let directoryCalls = 0;
let settingsGate: Promise<void> | undefined;
let directoryGate: Promise<void> | undefined;

mock.module('../../../src/lib/public-api-call', () => ({
	...publicAPICall,
	invokeTool: async (name: string, input: Record<string, unknown>) => {
		if (name === 'company_settings_get') {
			settingsCalls += 1;
			await settingsGate;
			return {
				name: '예시 주식회사',
				country: 'KR',
				locale: 'ko',
				timeZone: timeZoneAnswer,
				currencyCode: 'KRW',
				workLocations: [],
				leaveDays: 15,
				profileImageURL: null
			};
		}
		if (name === 'company_settings_update') {
			const nextZone = typeof input.timeZone === 'string' ? input.timeZone : timeZoneAnswer;
			timeZoneAnswer = nextZone;
			return {
				name: '예시 주식회사',
				country: 'KR',
				locale: 'ko',
				timeZone: nextZone,
				currencyCode: 'KRW',
				workLocations: [],
				leaveDays: 15,
				profileImageURL: null
			};
		}
		if (name === 'person_list') {
			directoryCalls += 1;
			await directoryGate;
			return {
				requesterID: 'member-1',
				count: peopleAnswer.length,
				people: peopleAnswer
			};
		}
		throw new Error(`Unexpected tool ${name}`);
	}
}));

const {
	companyTimeZone,
	saveCompanySettings,
	invalidateCompanyTimeZoneCache
} = await import('../../../src/lib/company/company-settings');
const {
	companyDirectory,
	invalidateCompanyDirectoryCache
} = await import('../../../src/lib/record/person-directory');
const { runSignOutCleanups } = await import('../../../src/lib/sign-out-cleanup');

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

function installBrowserWindow(pathname = '/alpha/calendar', origin = 'https://app.example.com'): void {
	Object.defineProperty(globalThis, 'window', {
		value: { location: { pathname, origin } },
		configurable: true,
		writable: true
	});
}

function restoreBrowserWindow(): void {
	if (originalWindowDescriptor) Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
	else Reflect.deleteProperty(globalThis, 'window');
}

afterAll(() => {
	mock.module('../../../src/lib/public-api-call', () => publicAPICall);
	restoreBrowserWindow();
	setSystemTime();
});

beforeEach(() => {
	installBrowserWindow();
	setSystemTime(new Date('2026-10-01T00:00:00Z'));
	timeZoneAnswer = 'Asia/Seoul';
	peopleAnswer = [{ personID: 'member-1', name: '이샘플', email: 'sample@example.com' }];
	settingsCalls = 0;
	directoryCalls = 0;
	settingsGate = undefined;
	directoryGate = undefined;
	invalidateCompanyTimeZoneCache();
	invalidateCompanyDirectoryCache();
});

afterEach(() => {
	restoreBrowserWindow();
	setSystemTime();
});

describe('companyTimeZone session cache', () => {
	test('deduplicates concurrent reads and serves cached value within TTL', async () => {
		const gate = Promise.withResolvers<void>();
		settingsGate = gate.promise;
		const first = companyTimeZone();
		const second = companyTimeZone();
		expect(settingsCalls).toBe(1);
		gate.resolve();
		expect(await Promise.all([first, second])).toEqual(['Asia/Seoul', 'Asia/Seoul']);

		expect(await companyTimeZone()).toBe('Asia/Seoul');
		expect(settingsCalls).toBe(1);
	});

	test('refreshes after TTL expires, on saveCompanySettings, and on sign-out cleanup', async () => {
		expect(await companyTimeZone()).toBe('Asia/Seoul');
		expect(settingsCalls).toBe(1);

		setSystemTime(new Date('2026-10-01T00:06:00Z'));
		timeZoneAnswer = 'America/Los_Angeles';
		expect(await companyTimeZone()).toBe('America/Los_Angeles');
		expect(settingsCalls).toBe(2);

		await saveCompanySettings({ timeZone: 'Europe/London' });
		expect(await companyTimeZone()).toBe('Europe/London');
		expect(settingsCalls).toBe(2);

		await runSignOutCleanups();
		timeZoneAnswer = 'Asia/Tokyo';
		expect(await companyTimeZone()).toBe('Asia/Tokyo');
		expect(settingsCalls).toBe(3);
	});

	test('isolates cached timezone by company slug and skips caching on SSR', async () => {
		installBrowserWindow('/alpha/calendar');
		timeZoneAnswer = 'Asia/Seoul';
		expect(await companyTimeZone()).toBe('Asia/Seoul');
		expect(settingsCalls).toBe(1);

		installBrowserWindow('/beta/calendar');
		timeZoneAnswer = 'America/New_York';
		expect(await companyTimeZone()).toBe('America/New_York');
		expect(settingsCalls).toBe(2);

		installBrowserWindow('/alpha/calendar');
		expect(await companyTimeZone()).toBe('Asia/Seoul');
		expect(settingsCalls).toBe(2);

		Reflect.deleteProperty(globalThis, 'window');
		timeZoneAnswer = 'UTC';
		expect(await companyTimeZone()).toBe('UTC');
		expect(await companyTimeZone()).toBe('UTC');
		expect(settingsCalls).toBe(4);
	});
});

describe('companyDirectory session cache', () => {
	test('deduplicates concurrent reads, isolates array mutations, and clears on sign-out', async () => {
		const gate = Promise.withResolvers<void>();
		directoryGate = gate.promise;
		const first = companyDirectory();
		const second = companyDirectory();
		expect(directoryCalls).toBe(1);
		gate.resolve();
		const [dirA, dirB] = await Promise.all([first, second]);
		expect(dirA.people).toHaveLength(1);
		dirA.people.push({ personID: 'mutated', name: '변조', email: 'mutated@example.com' });
		expect(dirB.people).toHaveLength(1);

		const cached = await companyDirectory();
		expect(cached.people).toHaveLength(1);
		expect(directoryCalls).toBe(1);

		setSystemTime(new Date('2026-10-01T00:02:00Z'));
		peopleAnswer = [
			...peopleAnswer,
			{ personID: 'member-2', name: '박예시', email: 'example@example.com' }
		];
		const afterExpiry = await companyDirectory();
		expect(afterExpiry.people).toHaveLength(2);
		expect(directoryCalls).toBe(2);

		await runSignOutCleanups();
		await companyDirectory();
		expect(directoryCalls).toBe(3);
	});

	test('isolates cached directory by company slug and skips caching on SSR', async () => {
		installBrowserWindow('/alpha/calendar');
		peopleAnswer = [{ personID: 'alpha-1', name: '이샘플', email: 'alpha@example.com' }];
		expect((await companyDirectory()).people.map((person) => person.personID)).toEqual(['alpha-1']);
		expect(directoryCalls).toBe(1);

		installBrowserWindow('/beta/calendar');
		peopleAnswer = [{ personID: 'beta-1', name: '박예시', email: 'beta@example.com' }];
		expect((await companyDirectory()).people.map((person) => person.personID)).toEqual(['beta-1']);
		expect(directoryCalls).toBe(2);

		installBrowserWindow('/alpha/calendar');
		expect((await companyDirectory()).people.map((person) => person.personID)).toEqual(['alpha-1']);
		expect(directoryCalls).toBe(2);

		Reflect.deleteProperty(globalThis, 'window');
		peopleAnswer = [{ personID: 'ssr-1', name: '최견본', email: 'ssr@example.com' }];
		expect((await companyDirectory()).people.map((person) => person.personID)).toEqual(['ssr-1']);
		expect((await companyDirectory()).people.map((person) => person.personID)).toEqual(['ssr-1']);
		expect(directoryCalls).toBe(4);
	});
});
