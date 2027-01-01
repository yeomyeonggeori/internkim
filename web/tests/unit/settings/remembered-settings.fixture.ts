import { mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compile, compileModule } from 'svelte/compiler';
import { Window } from 'happy-dom';
import { defaultLeavePolicy } from '../../../src/lib/attendance/leave-policy-defaults';
import type { AttendanceLeavePolicy, CompanyHoliday } from '../../../src/routes/admin/admin-types';
import type { AgentIdentity } from '../../../src/routes/settings/persona-api';

const scenario = process.argv[2];
const browser = new Window();
for (const name of Object.getOwnPropertyNames(browser)) {
	if (name in globalThis) continue;
	Object.defineProperty(globalThis, name, { value: Reflect.get(browser, name), configurable: true, writable: true });
}
Object.assign(globalThis, { window: browser, document: browser.document });

Bun.plugin({
	name: 'svelte',
	setup(build) {
		build.onLoad({ filter: /\.svelte$/ }, ({ path }) => ({
			contents: compile(readFileSync(path, 'utf8'), { filename: path, generate: 'client' }).js.code,
			loader: 'js'
		}));
		build.onLoad({ filter: /\.svelte\.(js|ts)$/ }, ({ path }) => ({
			contents: compileModule(new Bun.Transpiler({ loader: path.endsWith('.ts') ? 'ts' : 'js' }).transformSync(readFileSync(path, 'utf8')), { filename: path, generate: 'client' }).js.code,
			loader: 'js'
		}));
	}
});

mock.module('$app/environment', () => ({ browser: true, building: false, dev: false, version: '' }));
mock.module('$app/state', () => ({ page: { url: new URL('http://localhost/example-co') } }));
mock.module('svelte-sonner', () => ({ toast: { success: () => {}, error: () => {} } }));

const { flushSync, mount } = await import('svelte');
const { CachedRead, forgetCachedReadsOfAnotherCompany } = await import('../../../src/lib/cached-read.svelte');
const { createPageText } = await import('../../../src/lib/i18n/page-text.svelte');
const { adminText } = await import('../../../src/routes/admin/text');
const { pageNotices } = await import('../../../src/lib/components/page-notices.svelte');
const text = createPageText(adminText);

function shownNoticeTitles(): string {
	return pageNotices.shown.map((notice) => notice.title).join(' ');
}

class Answer<Value> {
	#settle = Promise.withResolvers<Value>();
	readonly read = new CachedRead(() => this.#settle.promise);

	arrive(value: Value): Promise<void> {
		this.#settle.resolve(value);
		return settled();
	}

	refuse(): Promise<void> {
		this.#settle.reject(new Error('read refused'));
		return settled();
	}

	startAnother(): (value: Value) => void {
		const earlier = this.#settle;
		this.#settle = Promise.withResolvers<Value>();
		return earlier.resolve;
	}
}

async function settled(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 5));
	flushSync();
}

const target = document.createElement('div');
document.body.appendChild(target);

function buttonNamed(name: string): HTMLButtonElement {
	const button = [...target.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name);
	if (!button) throw new Error(`no button is named ${name}`);
	return button;
}

function fieldAt(selector: string): HTMLInputElement | HTMLTextAreaElement {
	const field = target.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
	if (!field) throw new Error(`no field answers ${selector}`);
	return field;
}

function skeletonCount(): number {
	return target.querySelectorAll('[data-slot="skeleton"]').length;
}

function policyWith(addedName: string): AttendanceLeavePolicy {
	const policy = defaultLeavePolicy();
	const leaveTypes = policy.leaveTypes.map((leaveType) => (leaveType.id === 'annual' ? { ...leaveType, name: '샘플 연차' } : leaveType));
	return { ...policy, leaveTypes: [...leaveTypes, { ...leaveTypes[1], id: 'sample-added', systemKind: '', isSystem: false, name: addedName }] };
}

const circle = { id: 'sample-circle', name: '샘플 서클', isDefault: false, readableCategories: [], memberIDs: ['member-1'], channelName: null, channelID: null };
const person = { personID: 'member-1', name: '이샘플', email: 'sample@example.com' };

if (scenario === 'leave-policy') {
	const answer = new Answer<AttendanceLeavePolicy>();
	answer.read.remember(policyWith('지난 휴가'));
	mock.module('../../../src/routes/settings/settings-reads', () => ({ attendanceLeavePolicyRead: answer.read }));
	const { default: LeavePolicy } = await import('../../../src/routes/admin/attendance-leave-policy-settings.svelte');
	mount(LeavePolicy, { target });
	await settled();
	const editAnnualLabel = text.attendanceSettings.editNamed.replace('{name}', '샘플 연차');
	const trackingModes = () => [...target.querySelectorAll('[role="radio"]')];
	const look = () => ({
		showsOld: target.textContent?.includes('지난 휴가'),
		showsNew: target.textContent?.includes('새로 더한 휴가'),
		canEdit: target.querySelector<HTMLButtonElement>(`[aria-label="${editAnnualLabel}"]`)?.disabled === false,
		canAdd: !buttonNamed(text.attendanceSettings.add).disabled,
		canChangeTracking: trackingModes().length === 2 && trackingModes().every((mode) => !mode.hasAttribute('disabled'))
	});
	const remembered = look();
	await answer.arrive(policyWith('새로 더한 휴가'));
	console.log(JSON.stringify({ remembered, fresh: look() }));
} else if (scenario === 'leave-policy-refused') {
	const answer = new Answer<AttendanceLeavePolicy>();
	mock.module('../../../src/routes/settings/settings-reads', () => ({ attendanceLeavePolicyRead: answer.read }));
	const { default: LeavePolicy } = await import('../../../src/routes/admin/attendance-leave-policy-settings.svelte');
	mount(LeavePolicy, { target });
	await settled();
	const pendingSkeletons = skeletonCount() > 0;
	await answer.refuse();
	buttonNamed(text.attendanceSettings.add).click();
	flushSync();
	console.log(JSON.stringify({ pendingSkeletons, skeletons: skeletonCount(), saysWhy: shownNoticeTitles() }));
} else if (scenario === 'identity') {
	const answer = new Answer<AgentIdentity>();
	const identity: AgentIdentity = { schemaVersion: 1, names: ['김인턴'], role: '지난 일', introduction: '지난 소개' };
	answer.read.remember(identity);
	mock.module('../../../src/routes/settings/settings-reads', () => ({ agentIdentityRead: answer.read }));
	const { default: Identity } = await import('../../../src/routes/admin/agent-identity-section.svelte');
	mount(Identity, { target });
	await settled();
	const look = () => ({ role: fieldAt('#identity-role').value, canEdit: !fieldAt('#identity-role').disabled });
	const remembered = look();
	if (process.argv[3] === 'refused') await answer.refuse();
	else await answer.arrive({ ...identity, role: '새 일' });
	console.log(JSON.stringify({ remembered, after: look() }));
} else if (scenario === 'circles' || scenario === 'circles-room-refused') {
	const circles = new Answer<(typeof circle)[]>();
	const people = new Answer<(typeof person)[]>();
	const room = new Answer<{ categories: []; canManage: boolean }>();
	circles.read.remember([circle]);
	mock.module('../../../src/routes/settings/settings-reads', () => ({ circlesRead: circles.read, companyPeopleRead: people.read, dataRoomRead: room.read }));
	const { default: Circles } = await import('../../../src/routes/settings/circles.svelte');
	const { CompanyCirclesState } = await import('../../../src/routes/settings/company-circles-state.svelte');
	const { dataRoomText } = await import('../../../src/lib/data-room/text');
	const circleText = createPageText(dataRoomText);
	const choosable = new CompanyCirclesState(circleText);
	void choosable.load();
	mount(Circles, { target });
	await people.arrive([person]);
	const showsTheCircle = () => target.textContent?.includes('샘플 서클');
	if (scenario === 'circles') {
		await room.arrive({ categories: [], canManage: true });
		const look = () => ({ shown: showsTheCircle(), canChoose: choosable.isFresh, canEditCircle: !buttonNamed(circleText.edit).disabled });
		const remembered = look();
		await circles.arrive([circle]);
		console.log(JSON.stringify({ remembered, fresh: look() }));
	} else {
		await circles.arrive([circle]);
		const pendingSkeletons = skeletonCount() > 0;
		await room.refuse();
		console.log(JSON.stringify({ pendingSkeletons, shown: showsTheCircle(), skeletons: skeletonCount(), saysWhy: shownNoticeTitles() }));
	}
} else if (scenario === 'company-fields') {
	const circles = new Answer<(typeof circle)[]>();
	const room = new Answer<object>();
	const company = new Answer<object>();
	const changes: string[] = [];
	mock.module('$lib/public-api-call', () => ({ invokeTool: async (name: string) => { changes.push(name); return {}; } }));
	mock.module('../../../src/routes/settings/settings-reads', () => ({ circlesRead: circles.read, dataRoomRead: room.read, dataRoomCompanyRead: company.read }));
	const { default: CompanyFields } = await import('../../../src/routes/settings/company-fields.svelte');
	mount(CompanyFields, { target });
	await room.arrive({ categories: [], canManage: true, publicDocumentIDs: [], fields: [{ kind: 'profile', field: 'representative', categoryCode: null, name: null, nameKO: null, unit: null, isPublic: false }] });
	await company.arrive({ profile: { representative: '이샘플' }, metrics: [], records: [] });
	const pendingSkeletons = skeletonCount() > 0;
	await circles.refuse();
	target.querySelector<HTMLButtonElement>('[role="switch"]')?.click();
	await settled();
	console.log(JSON.stringify({ pendingSkeletons, changes, skeletons: skeletonCount(), saysWhy: shownNoticeTitles() }));
} else if (scenario === 'holidays') {
	const listed: CompanyHoliday = { id: 'listed', title: '창립기념일', date: '2026-05-01', recursAnnually: true, createdAt: '', updatedAt: '' };
	const added: CompanyHoliday = { id: 'added', title: '샘플 휴일', date: '2026-06-01', recursAnnually: false, createdAt: '', updatedAt: '' };
	const answer = new Answer<{ holidays: CompanyHoliday[] }>();
	mock.module('../../../src/routes/settings/settings-reads', () => ({ companyHolidaysRead: answer.read }));
	mock.module('../../../src/routes/admin/company-holidays-api', () => ({ createCompanyHoliday: async () => added, updateCompanyHoliday: async () => added, deleteCompanyHoliday: async () => {} }));
	const { CompanyHolidaySettingsState } = await import('../../../src/routes/admin/company-holiday-settings-state.svelte');
	const state = new CompanyHolidaySettingsState(text.companyHolidays);
	void state.load();
	if (process.argv[3] === 'refused') await answer.refuse();
	const arriveLate = answer.startAnother();
	state.startCreate();
	state.updateDraft({ title: added.title, date: added.date });
	await state.save();
	const rememberedBeforeTheAnswer = answer.read.value ?? null;
	await answer.arrive({ holidays: [listed, added] });
	arriveLate({ holidays: [listed] });
	await settled();
	console.log(JSON.stringify({ rememberedBeforeTheAnswer, shown: state.holidays.map((holiday) => holiday.id), remembered: answer.read.value?.holidays.map((holiday) => holiday.id) }));
} else if (scenario === 'another-company') {
	const read = new CachedRead(async () => 'answer');
	forgetCachedReadsOfAnotherCompany('company-a');
	read.remember('company a');
	forgetCachedReadsOfAnotherCompany('company-a');
	forgetCachedReadsOfAnotherCompany('');
	const sameCompany = read.value;
	forgetCachedReadsOfAnotherCompany('company-b');
	console.log(JSON.stringify({ sameCompany, anotherCompany: read.value ?? null }));
}
