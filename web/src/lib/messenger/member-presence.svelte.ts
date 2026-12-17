import { onMembersOnline } from '$lib/host-bridge';
import { isSupabaseConfigured } from '$lib/supabase-session';

class MemberPresence {
	#online = $state<ReadonlySet<string>>(new Set());

	isOnline(memberID: string): boolean {
		return this.#online.has(memberID);
	}

	keepMineShared(): () => void {
		if (!isSupabaseConfigured()) return () => {};
		const stopFollowing = onMembersOnline((online) => {
			this.#online = online;
		});
		return () => {
			stopFollowing();
			this.#online = new Set();
		};
	}
}

export const memberPresence = new MemberPresence();

export type AvatarPresence = { isOnline?: boolean; presenceLabel?: string };

export type PresencePerson = { memberID?: string; isAgent?: boolean };

export function avatarPresenceOf(
	person: PresencePerson | undefined,
	labels: { presenceOnline: string; presenceOffline: string }
): AvatarPresence {
	if (person?.isAgent) return { isOnline: true, presenceLabel: labels.presenceOnline };
	if (!person?.memberID) return {};
	const isOnline = memberPresence.isOnline(person.memberID);
	return { isOnline, presenceLabel: isOnline ? labels.presenceOnline : labels.presenceOffline };
}
