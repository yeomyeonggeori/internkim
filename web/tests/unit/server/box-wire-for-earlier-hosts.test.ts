import { describe, expect, test } from 'bun:test';
import type { BoxSession } from '$lib/server/box';
import {
	placementWithWhatEarlierHostsRead,
	sessionWithWhatEarlierHostsRead,
	shortOfReleaseWithWhatEarlierHostsRead
} from '$lib/server/box-wire-for-earlier-hosts';
import whatAFollowerReadsBeforeHoldsTheCompany from '../fixtures/box-session-a-follower-reads-before-holds-the-company.json';

const followerSession: BoxSession = {
	configuration: {
		schemaVersion: 1,
		appURL: 'https://app.example.com',
		company: { id: '7f000000-0000-4000-8000-0000000001a1', name: '샘플회사', slug: 'sample-company' },
		centralPlane: { projectURL: 'https://plane.example.com', publishableKey: 'sb_publishable_sample' },
		gatewayURL: 'https://gateway.example.com'
	},
	session: { companyID: '7f000000-0000-4000-8000-0000000001a1', accessToken: 'a.follower.session', expiresAt: 1797000000 },
	holdsTheCompany: false,
	sealingKey: 'e06Qm75__kTEZaIgA31gjuNYl9Me-XLwf3SJLLD3PxM',
	sealedCompanyKey: null,
	sealedModelKey: null,
	awaitingCompanyKey: [],
	boxesAwaitingCompanyKey: [],
	awaitsAnAdministrator: false,
	keepsBackups: true,
	lease: null,
	targetVersion: 'v0.0.94',
	restartsToFollowTheModelPayer: false
};

function onTheWire(answer: unknown): Record<string, unknown> {
	return JSON.parse(JSON.stringify(answer));
}

function keysAHostReads(answer: Record<string, unknown>, reads: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(Object.keys(reads).map((key) => [key, answer[key]]));
}

describe('a session answered to a host released before hosts read holdsTheCompany', () => {
	test('carries every key that host reads, with the role a follower read', () => {
		const answer = onTheWire(sessionWithWhatEarlierHostsRead(followerSession));
		expect(keysAHostReads(answer, whatAFollowerReadsBeforeHoldsTheCompany)).toEqual(whatAFollowerReadsBeforeHoldsTheCompany);
	});

	test('names the box that holds the company service', () => {
		expect(sessionWithWhatEarlierHostsRead({ ...followerSession, holdsTheCompany: true }).role).toBe('service');
	});
});

describe('what an earlier host reads beside a session', () => {
	test('the share placement names the followers as its standbys', () => {
		const followers = [{ publicKey: 'follower-b', keptThrough: '2026-12-12T00:00:00.000Z' }];
		expect(onTheWire(placementWithWhatEarlierHostsRead({ followersDigest: 'd1', followers }))).toMatchObject({ standbysDigest: 'd1', standbys: followers });
	});

	test('the boxes short of a release are its standby boxes short of it', () => {
		const shortOfIt = [{ publicKey: 'follower-b', hostName: 'annex', packageVersion: 'v0.0.93' }];
		expect(shortOfReleaseWithWhatEarlierHostsRead(shortOfIt)).toMatchObject({ standbyBoxesShortOfIt: shortOfIt });
	});
});
