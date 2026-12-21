import { getContext, setContext } from 'svelte';
import { createScopedCache } from '$lib/cache/scoped-cache';
import { invokeTool, ToolRefused } from '$lib/public-api-call';
import { userFacingFailure } from '$lib/user-facing-failure';
import {
	attendanceTeamPageSchema,
	type AttendanceTeamPage,
	type AttendanceTeamPageInput
} from '$lib/attendance/team-page';
import { expectedTeamMembers, memberPageSize, type TeamMember } from './expected-team-members';

type Team = AttendanceTeamPage['teams'][number];
export type MemberStatusFilter = NonNullable<AttendanceTeamPageInput['statusFilter']>;

export const companyScopeKey = 'company';
export const teamPageSize = 6;

type TeamSnapshot = {
	companyName: string;
	companySummary: AttendanceTeamPage['companySummary'];
	teams: Team[];
	teamTotal: number;
	timeZone: string;
	serverTime: string;
};

type MemberSnapshot = { members: TeamMember[]; memberTotal: number };

const teamSnapshots = createScopedCache<TeamSnapshot>({ maxEntries: 4 });
const memberSnapshots = createScopedCache<MemberSnapshot>({ maxEntries: 24 });

export class AttendanceTeamState {
	teams = $state<Team[]>([]);
	members = $state<TeamMember[]>([]);
	expectedMembers = $state<(TeamMember | undefined)[]>([]);
	teamOffset = $state(0);
	teamTotal = $state(0);
	memberOffset = $state(0);
	memberTotal = $state(0);
	selectedTeamKey = $state('');
	searchText = $state('');
	locationFilter = $state('');
	statusFilter = $state<MemberStatusFilter | ''>('');
	isLoadingTeams = $state(false);
	isLoadingMembers = $state(false);
	hasLoadedTeams = $state(false);
	hasLoadedMembers = $state(false);
	isShowingEarlierTeams = $state(false);
	isShowingEarlierMembers = $state(false);
	error = $state('');
	memberError = $state('');
	companyName = $state('');
	companySummary = $state<AttendanceTeamPage['companySummary']>();
	timeZone = $state('');
	serverTime = $state('');
	revision = $state(0);
	private started = false;
	private disposed = false;
	private teamsSequence = 0;
	private membersSequence = 0;

	constructor(private readonly loadFailedMessage: string, private readonly cacheScope = '') {
		const cached = cacheScope ? teamSnapshots.get(cacheScope) : undefined;
		if (cached) {
			this.companyName = cached.companyName;
			this.companySummary = cached.companySummary;
			this.teams = cached.teams;
			this.teamTotal = cached.teamTotal;
			this.timeZone = cached.timeZone;
			this.serverTime = cached.serverTime;
			this.hasLoadedTeams = true;
		}
	}

	start(): void {
		if (this.started || this.disposed) return;
		this.started = true;
		void this.loadTeams();
	}

	dispose(): void {
		this.disposed = true;
		this.teamsSequence += 1;
		this.membersSequence += 1;
	}

	async refresh(resetPages = false): Promise<void> {
		if (!this.started || this.disposed) return;
		await Promise.all([
			this.loadTeams(resetPages ? 0 : this.teamOffset),
			this.selectedTeamKey ? this.loadMembers(resetPages ? 0 : this.memberOffset) : Promise.resolve()
		]);
		if (!this.disposed) this.revision += 1;
	}

	async loadTeams(offset = this.teamOffset): Promise<void> {
		if (this.disposed) return;
		const sequence = ++this.teamsSequence;
		if (offset !== this.teamOffset) this.isShowingEarlierTeams = true;
		this.teamOffset = offset;
		this.isLoadingTeams = true;
		this.error = '';
		try {
			const page = await this.read({ pageKind: 'teams', teamOffset: offset, teamLimit: teamPageSize });
			if (this.disposed || sequence !== this.teamsSequence) return;
			if (page.teamTotal > 0 && offset >= page.teamTotal) {
				void this.loadTeams(Math.floor((page.teamTotal - 1) / teamPageSize) * teamPageSize);
				return;
			}
			this.companyName = page.companyName ?? '';
			this.companySummary = page.companySummary;
			this.teams = page.teams;
			this.hasLoadedTeams = true;
			this.isShowingEarlierTeams = false;
			this.teamTotal = page.teamTotal;
			this.timeZone = page.timeZone;
			this.serverTime = page.serverTime;
			if (this.cacheScope && offset === 0) {
				teamSnapshots.set(this.cacheScope, {
					companyName: this.companyName,
					companySummary: this.companySummary,
					teams: this.teams,
					teamTotal: this.teamTotal,
					timeZone: this.timeZone,
					serverTime: this.serverTime
				});
			}
			if (this.selectedTeamKey && this.selectedTeamKey !== companyScopeKey && !page.teams.some((team) => team.teamKey === this.selectedTeamKey)) {
				this.clearSelection();
			}
		} catch (error) {
			if (this.disposed || sequence !== this.teamsSequence) return;
			if (error instanceof ToolRefused && [401, 403].includes(error.status)) {
				if (this.cacheScope) teamSnapshots.delete(this.cacheScope);
				memberSnapshots.clear();
				this.forgetTeams();
				this.teamTotal = 0;
				this.companySummary = undefined;
				this.clearSelection();
			}
			if (this.isShowingEarlierTeams) this.forgetTeams();
			this.error = userFacingFailure('team attendance failed to load', error, { failed: this.loadFailedMessage });
		} finally {
			if (!this.disposed && sequence === this.teamsSequence) this.isLoadingTeams = false;
		}
	}

	selectTeam(teamKey: string, status: MemberStatusFilter | '' = ''): void {
		this.selectedTeamKey = teamKey;
		this.memberOffset = 0;
		this.searchText = '';
		this.locationFilter = '';
		this.statusFilter = status;
		this.isShowingEarlierMembers = false;
		this.expectedMembers = this.membersOnCards();
		this.showRememberedMembers();
		void this.loadMembers(0);
	}

	clearSelection(): void {
		this.membersSequence += 1;
		this.isLoadingMembers = false;
		this.selectedTeamKey = '';
		this.forgetMembers();
		this.memberOffset = 0;
		this.memberError = '';
	}

	filter(search: string, location: string, status: MemberStatusFilter | ''): void {
		this.isShowingEarlierMembers = this.members.length > 0;
		if (!this.isShowingEarlierMembers) this.forgetMembers();
		this.searchText = search;
		this.locationFilter = location;
		this.statusFilter = status;
		this.memberOffset = 0;
		void this.loadMembers(0);
	}

	async loadMembers(offset = this.memberOffset): Promise<void> {
		if (this.disposed || !this.selectedTeamKey) return;
		const sequence = ++this.membersSequence;
		if (offset !== this.memberOffset) this.isShowingEarlierMembers = true;
		this.memberOffset = offset;
		this.isLoadingMembers = true;
		this.memberError = '';
		try {
			const page = await this.read({
				pageKind: 'members',
				...(this.selectedTeamKey === companyScopeKey ? {} : { selectedTeamKey: this.selectedTeamKey }),
				...(this.statusFilter ? { statusFilter: this.statusFilter } : {}),
				memberOffset: offset, memberLimit: memberPageSize,
				searchText: this.searchText.trim(), locationFilter: this.locationFilter
			});
			if (this.disposed || sequence !== this.membersSequence) return;
			if (page.memberTotal > 0 && offset >= page.memberTotal) {
				void this.loadMembers(Math.floor((page.memberTotal - 1) / memberPageSize) * memberPageSize);
				return;
			}
			this.members = page.members;
			this.hasLoadedMembers = true;
			this.isShowingEarlierMembers = false;
			this.memberTotal = page.memberTotal;
			this.rememberMembers();
			this.timeZone = page.timeZone;
			this.serverTime = page.serverTime;
		} catch (error) {
			if (this.disposed || sequence !== this.membersSequence) return;
			const isRefused = error instanceof ToolRefused && [401, 403].includes(error.status);
			if (isRefused) memberSnapshots.clear();
			if (isRefused || this.isShowingEarlierMembers) this.forgetMembers();
			this.memberError = userFacingFailure('team members failed to load', error, { failed: this.loadFailedMessage });
		} finally {
			if (!this.disposed && sequence === this.membersSequence) this.isLoadingMembers = false;
		}
	}

	private forgetTeams(): void {
		this.teams = [];
		this.hasLoadedTeams = false;
		this.isShowingEarlierTeams = false;
	}

	private forgetMembers(): void {
		this.members = [];
		this.expectedMembers = [];
		this.memberTotal = 0;
		this.hasLoadedMembers = false;
		this.isShowingEarlierMembers = false;
	}

	private membersOnCards(): (TeamMember | undefined)[] {
		if (this.selectedTeamKey === companyScopeKey) {
			return this.companySummary ? expectedTeamMembers(this.teams, this.companySummary, this.statusFilter) : [];
		}
		const team = this.teams.find((candidate) => candidate.teamKey === this.selectedTeamKey);
		return team ? expectedTeamMembers([team], team, this.statusFilter) : [];
	}

	private showRememberedMembers(): void {
		const remembered = memberSnapshots.get(this.memberSnapshotKey());
		this.members = remembered?.members ?? [];
		this.memberTotal = remembered?.memberTotal ?? 0;
		this.hasLoadedMembers = remembered !== undefined;
	}

	private rememberMembers(): void {
		if (this.memberOffset > 0 || this.searchText.trim() || this.locationFilter) return;
		memberSnapshots.set(this.memberSnapshotKey(), { members: this.members, memberTotal: this.memberTotal });
	}

	private memberSnapshotKey(): string {
		return this.cacheScope ? JSON.stringify([this.cacheScope, this.selectedTeamKey, this.statusFilter]) : '';
	}

	private async read(input: AttendanceTeamPageInput): Promise<AttendanceTeamPage> {
		return attendanceTeamPageSchema.parse(await invokeTool('attendance_team_dashboard_get', input));
	}
}

const teamStateKey = Symbol('attendance-team-state');

export function setAttendanceTeamState(state: AttendanceTeamState): void {
	setContext(teamStateKey, state);
}

export function getAttendanceTeamState(): AttendanceTeamState {
	const state = getContext<AttendanceTeamState | undefined>(teamStateKey);
	if (!state) throw new Error('AttendanceTeamState not provided');
	return state;
}
