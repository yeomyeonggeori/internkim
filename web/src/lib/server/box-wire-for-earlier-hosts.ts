import type { SharePlacement } from '$lib/company/box';
import type { BoxSession, BoxShortOfRelease } from './box';

export type SessionEarlierHostsRead = BoxSession & { role: 'service' | 'standby' };

export type PlacementEarlierHostsRead = SharePlacement & { standbysDigest: string; standbys: SharePlacement['followers'] };

export type ShortOfReleaseEarlierHostsRead = { otherBoxesShortOfIt: BoxShortOfRelease[]; standbyBoxesShortOfIt: BoxShortOfRelease[] };

export function sessionWithWhatEarlierHostsRead(session: BoxSession): SessionEarlierHostsRead {
	return { ...session, role: session.holdsTheCompany ? 'service' : 'standby' };
}

export function placementWithWhatEarlierHostsRead(placement: SharePlacement): PlacementEarlierHostsRead {
	return { ...placement, standbysDigest: placement.followersDigest, standbys: placement.followers };
}

export function shortOfReleaseWithWhatEarlierHostsRead(otherBoxesShortOfIt: BoxShortOfRelease[]): ShortOfReleaseEarlierHostsRead {
	return { otherBoxesShortOfIt, standbyBoxesShortOfIt: otherBoxesShortOfIt };
}
