import { companyPathOf, companySlugOf } from '$lib/company-path';
import type MailIcon from '@lucide/svelte/icons/mail';
import BellIcon from '@lucide/svelte/icons/bell';
import BotIcon from '@lucide/svelte/icons/bot';
import Building2Icon from '@lucide/svelte/icons/building-2';
import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
import CreditCardIcon from '@lucide/svelte/icons/credit-card';
import FlagIcon from '@lucide/svelte/icons/flag';
import KeyRoundIcon from '@lucide/svelte/icons/key-round';
import MessageCircleIcon from '@lucide/svelte/icons/message-circle';
import MonitorIcon from '@lucide/svelte/icons/monitor';
import PuzzleIcon from '@lucide/svelte/icons/puzzle';
import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
import SparklesIcon from '@lucide/svelte/icons/sparkles';
import UserRoundIcon from '@lucide/svelte/icons/user-round';
import UsersIcon from '@lucide/svelte/icons/users';

export type SettingsGroup = 'mine' | 'company' | 'agent';

export type SettingsSectionID =
	| 'profile'
	| 'security'
	| 'notifications'
	| 'messenger'
	| 'my-agent'
	| 'company'
	| 'members'
	| 'reports'
	| 'attendance'
	| 'billing'
	| 'agent'
	| 'skills'
	| 'data-protection'
	| 'host';

export type SettingsAccess = {
	isSupabaseConfigured: boolean;
	role: 'admin' | 'member' | 'unknown';
};

export type SettingsAvailability = 'shown' | 'hidden' | 'unknown';

export type SettingsSection = {
	id: SettingsSectionID;
	group: SettingsGroup;
	icon: typeof MailIcon;
	availability: (access: SettingsAccess) => SettingsAvailability;
};

export type SettingsSectionBadge = { label: string; description: string };

export type SettingsSectionBadges = Partial<Record<SettingsSectionID, SettingsSectionBadge>>;

export type SettingsSectionGroup = { group: SettingsGroup; sections: SettingsSection[] };

const settingsGroups: SettingsGroup[] = ['mine', 'company', 'agent'];

function always(): SettingsAvailability {
	return 'shown';
}

function whenSupabaseIsConfigured(access: SettingsAccess): SettingsAvailability {
	return access.isSupabaseConfigured ? 'shown' : 'hidden';
}

function onceTheRoleIsKnownWithSupabase(access: SettingsAccess): SettingsAvailability {
	if (!access.isSupabaseConfigured) return 'hidden';
	return access.role === 'unknown' ? 'unknown' : 'shown';
}

function forAdministrators(access: SettingsAccess): SettingsAvailability {
	if (access.role === 'unknown') return 'unknown';
	return access.role === 'admin' ? 'shown' : 'hidden';
}

function forAdministratorsWithSupabase(access: SettingsAccess): SettingsAvailability {
	return access.isSupabaseConfigured ? forAdministrators(access) : 'hidden';
}

export const settingsSections: SettingsSection[] = [
	{ id: 'profile', group: 'mine', icon: UserRoundIcon, availability: whenSupabaseIsConfigured },
	{ id: 'security', group: 'mine', icon: KeyRoundIcon, availability: always },
	{ id: 'notifications', group: 'mine', icon: BellIcon, availability: always },
	{ id: 'messenger', group: 'mine', icon: MessageCircleIcon, availability: whenSupabaseIsConfigured },
	{ id: 'my-agent', group: 'mine', icon: BotIcon, availability: always },
	{ id: 'company', group: 'company', icon: Building2Icon, availability: forAdministrators },
	{ id: 'members', group: 'company', icon: UsersIcon, availability: forAdministrators },
	{ id: 'reports', group: 'company', icon: FlagIcon, availability: forAdministratorsWithSupabase },
	{ id: 'attendance', group: 'company', icon: CalendarClockIcon, availability: forAdministrators },
	{ id: 'billing', group: 'company', icon: CreditCardIcon, availability: forAdministratorsWithSupabase },
	{ id: 'agent', group: 'agent', icon: SparklesIcon, availability: forAdministrators },
	{ id: 'skills', group: 'agent', icon: PuzzleIcon, availability: forAdministrators },
	{ id: 'data-protection', group: 'agent', icon: ShieldCheckIcon, availability: forAdministrators },
	{ id: 'host', group: 'agent', icon: MonitorIcon, availability: onceTheRoleIsKnownWithSupabase }
];

export function firstSettingsSectionID(access: SettingsAccess): SettingsSectionID {
	const first = settingsSections.find((section) => section.availability(access) !== 'hidden');
	return (first ?? settingsSections[0]).id;
}

export function settingsAccessOf(role: { isLoading: boolean; isAdmin: boolean }, isSupabaseConfigured: boolean): SettingsAccess {
	return {
		isSupabaseConfigured,
		role: role.isLoading ? 'unknown' : role.isAdmin ? 'admin' : 'member'
	};
}

export function visibleSettingsGroups(access: SettingsAccess): SettingsSectionGroup[] {
	return settingsGroups
		.map((group) => ({
			group,
			sections: settingsSections.filter((section) => section.group === group && section.availability(access) === 'shown')
		}))
		.filter((entry) => entry.sections.length > 0);
}

export function settingsSectionAvailability(id: SettingsSectionID, access: SettingsAccess): SettingsAvailability {
	return settingsSections.find((section) => section.id === id)?.availability(access) ?? 'hidden';
}

export function settingsSectionIDOf(routePath: string): SettingsSectionID | null {
	const [, root = '', segment = ''] = routePath.split('/');
	if (root !== 'settings') return null;
	return settingsSections.find((section) => section.id === segment)?.id ?? null;
}

export function settingsPath(pathname: string, sectionID?: SettingsSectionID): string {
	return companyPathOf(companySlugOf(pathname), sectionID ? `/settings/${sectionID}` : '/settings');
}
