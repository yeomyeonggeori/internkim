import { attendancePreviewEnabled } from '$lib/attendance/attendance-preview';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { adminApiFetch } from '$lib/admin-api';
import { mailUnread } from '$lib/mail/unread-total.svelte';
import { messengerUnread } from '$lib/messenger/unread-total.svelte';
import { feedbackFormURL } from '$lib/components/app-rail-config';
import type { AppRailItem } from '$lib/components/app-rail-types';
import { appShellText } from '$lib/i18n/app-shell-text';
import { createPageText } from '$lib/i18n/page-text.svelte';
import { isSupabaseConfigured, signOutOfSupabase, supabaseMember } from '$lib/supabase-session';
import { companyPathOf, routePathOf } from '$lib/company-path';
import { homePath } from '$lib/home-path';
import { hostUpdate } from '$lib/host/host-update.svelte';
import type { UserRole } from '$lib/types';
import type { WebAuthSession } from '$lib/web-auth-session';
import ActivityIcon from '@lucide/svelte/icons/activity';
import { appSectionIcons } from '$lib/components/app-section-icons';
import CircleHelpIcon from '@lucide/svelte/icons/circle-help';
import CogIcon from '@lucide/svelte/icons/cog';
import SproutIcon from '@lucide/svelte/icons/sprout';
import { withReturnPath } from '$lib/return-path';

type AdminSession = {
	email?: string;
	claimedAdminEmail?: string;
	isAdmin?: boolean;
	role?: UserRole;
	canViewTasks?: boolean;
};

const text = createPageText(appShellText);

class AppNavigation {
	userEmail = $state('');
	userName = $state('');
	userMemberID = $state('');
	adminRole = $state<UserRole>('member');
	canViewTasks = $state(true);
	companySlug = $state('');
	private badgeCounts = $state<{ requestedTasks: number; participatingEvents: number } | null>(null);
	private loadGeneration = 0;

	currentPath = $derived(routePathOf(page.url.pathname));
	link = (path: string) => companyPathOf(this.companySlug, path === '/' ? path : path.replace(/\/$/, ''));
	displayUserName = $derived(this.userName || text.workspace);

	apps = $derived<AppRailItem[]>([
		{
			href: this.link('/assistant/'),
			label: text.internKim,
			icon: SproutIcon,
			badgeCount: messengerUnread.agentTotal,
			badgeCountLabel: text.unreadAgentMessages
		},
		{
			href: this.link('/messenger/'),
			label: text.messenger,
			icon: appSectionIcons.messenger,
			badgeCount: messengerUnread.total,
			badgeCountLabel: text.unreadMessages,
			badgeArrivals: messengerUnread.arrivals
		},
		{ href: this.link('/task/'), label: text.task, icon: appSectionIcons.task, badgeCount: this.badgeCounts?.requestedTasks ?? 0 },
		{ href: this.link('/calendar/'), label: text.calendar, icon: appSectionIcons.calendar, badgeCount: this.badgeCounts?.participatingEvents ?? 0 },
		{
			href: this.link('/mail/'),
			label: text.mail,
			icon: appSectionIcons.mail,
			badgeCount: mailUnread.total,
			badgeCountLabel: text.unreadMail,
			badgeArrivals: mailUnread.arrivals
		},
		{ href: this.link('/attendance/'), label: text.attendance, icon: appSectionIcons.attendance },
		{ href: this.link('/organization/'), label: text.organization, icon: appSectionIcons.organization },
		{ href: this.link('/crm/'), label: text.crm, icon: appSectionIcons.crm },
		{ href: this.link('/data-room/'), label: text.dataRoom, icon: appSectionIcons.dataRoom }
	]);

	workspace = $derived<AppRailItem[]>([
		{ href: this.link('/memory/'), label: text.memory, icon: appSectionIcons.memory },
		{ href: this.link('/files/'), label: text.files, icon: appSectionIcons.files },
		...(this.canViewTasks
			? [
					{ href: this.link('/runs/'), label: text.tasks, icon: ActivityIcon }
				]
			: []),
		{ href: this.link('/settings/'), label: text.settings, icon: CogIcon }
	]);

	mobilePrimaryItems = $derived(this.appsAt(['/assistant', '/messenger', '/task', '/calendar']));
	mobileMoreItems = $derived([...this.appsAt(['/attendance', '/mail', '/organization', '/crm', '/data-room']), ...this.workspace]);
	morePath = $derived(this.link('/more/'));

	contactItem = $derived<AppRailItem>({ href: feedbackFormURL, label: text.contact, icon: CircleHelpIcon });

	isActive = (href: string) => {
		const base = routePathOf(href).replace(/\/$/, '');
		return this.currentPath === base || this.currentPath.startsWith(`${base}/`);
	};

	load = async (session: WebAuthSession | null) => {
		const generation = ++this.loadGeneration;
		if (!session?.authenticated) {
			this.clearSession();
			return;
		}
		if (attendancePreviewEnabled()) { this.userEmail = session.email; this.userName = '이샘플'; this.adminRole = 'admin'; return; }
		this.userEmail = session.email;
		this.userName = session.email ? session.email.split('@')[0] : '';
		this.canViewTasks = session.canViewTasks;
		messengerUnread.follow();
		mailUnread.follow(session.email);
		if (isSupabaseConfigured()) {
			const member = await supabaseMember();
			if (generation !== this.loadGeneration) return;
			this.userMemberID = member.memberID;
			this.userName = member.name || this.userName;
			this.adminRole = member.role;
			this.companySlug = member.companySlug;
			if (member.role === 'admin') void hostUpdate.read();
			return;
		}
		void import('$lib/components/app-badge-counts.svelte')
			.then(({ appBadgeCounts }) => {
				if (generation !== this.loadGeneration) return;
				this.badgeCounts = appBadgeCounts;
				void appBadgeCounts.load(session.email);
			})
			.catch(() => undefined);
		try {
			const response = await adminApiFetch('/admin/api/session');
			if (generation !== this.loadGeneration) return;
			if (!response.ok) {
				this.adminRole = 'member';
				return;
			}
			const adminSession = (await response.json()) as AdminSession;
			if (generation !== this.loadGeneration) return;
			this.adminRole = normalizeSessionRole(adminSession);
			this.canViewTasks = adminSession.canViewTasks === true || this.adminRole === 'admin';
			const adminEmail = adminSession.email || adminSession.claimedAdminEmail || '';
			if (!adminEmail) {
				this.adminRole = 'member';
				return;
			}
			this.userEmail = adminEmail;
			this.userName = adminEmail.split('@')[0];
		} catch {
			if (generation !== this.loadGeneration) return;
			this.adminRole = 'member';
		}
	};

	logOut = async () => {
		if (isSupabaseConfigured()) {
			await signOutOfSupabase();
			await goto(homePath, { replaceState: true, invalidateAll: true });
			return;
		}
		let redirectURL = homePath;
		try {
			const response = await fetch(withReturnPath('/auth/logout', this.currentPath), {
				method: 'POST',
				credentials: 'include'
			});
			if (response.ok) {
				const logoutResponse = (await response.json()) as { redirectURL?: string };
				redirectURL = logoutResponse.redirectURL || redirectURL;
			}
		} finally {
			location.replace(redirectURL);
		}
	};

	private appsAt(paths: string[]): AppRailItem[] {
		return paths.flatMap((path) => this.apps.filter((item) => routePathOf(item.href).replace(/\/$/, '') === path));
	}

	private clearSession() {
		this.loadGeneration += 1;
		hostUpdate.forget();
		messengerUnread.forget();
		mailUnread.forget();
		this.userEmail = '';
		this.userName = '';
		this.userMemberID = '';
		this.adminRole = 'member';
		this.canViewTasks = false;
		this.badgeCounts = null;
	}

}

function normalizeSessionRole(session: AdminSession): UserRole {
	if (session.role === 'admin' || session.isAdmin) return 'admin';
	return 'member';
}

export const appNavigation = new AppNavigation();
