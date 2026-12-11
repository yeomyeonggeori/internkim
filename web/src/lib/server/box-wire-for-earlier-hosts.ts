import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { BoxRefused, checkViolation, type BoxRow, type BoxSession, type BoxShortOfRelease } from './box';

export type SessionEarlierHostsRead = BoxSession & { role: 'service' | 'standby' };

export const boxShareReportSchema = z.object({
	rankedAgainst: z.string().regex(/^[0-9a-f]{64}$/),
	keptThrough: z.iso.datetime({ offset: true }).nullable(),
	sharePieces: z.number().int(),
	heldPieces: z.number().int(),
	logPieces: z.number().int()
}).strict();

export type BoxShareReport = z.infer<typeof boxShareReportSchema>;

export type SharePlacement = {
	followersDigest: string;
	followers: { publicKey: string; keptThrough: string | null }[];
};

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

const sharePlacementSchema = z.array(z.object({ public_key: z.string(), kept_through: z.string().nullable() }));

export async function reportBoxShare(client: SupabaseClient, box: BoxRow, report: BoxShareReport | null): Promise<SharePlacement> {
	if (report) await noteBoxShare(client, box, report);
	const [digest, placed] = await Promise.all([
		client.rpc('followers_digest_of', { followed_company: box.companyID }),
		client.rpc('share_placement_of', { placed_company: box.companyID })
	]);
	if (digest.error) throw new Error(`followers of ${box.companyID}: ${digest.error.message}`);
	if (placed.error) throw new Error(`where the log of ${box.companyID} is placed: ${placed.error.message}`);
	return {
		followersDigest: z.string().parse(digest.data),
		followers: sharePlacementSchema.parse(placed.data).map((follower) => ({ publicKey: follower.public_key, keptThrough: follower.kept_through }))
	};
}

async function noteBoxShare(client: SupabaseClient, box: BoxRow, report: BoxShareReport): Promise<void> {
	const { error } = await client.rpc('note_box_share', {
		box_key: box.publicKey,
		reported_digest: report.rankedAgainst,
		reported_kept_through: report.keptThrough,
		reported_share_pieces: report.sharePieces,
		reported_held_pieces: report.heldPieces,
		reported_log_pieces: report.logPieces
	});
	if (error?.code === checkViolation) throw new BoxRefused(`the record refused this share: ${error.message}`, 400);
	if (error) throw new Error(`share of box ${box.publicKey}: ${error.message}`);
}
