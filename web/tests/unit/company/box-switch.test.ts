import { describe, expect, test } from 'bun:test';
import type { BoxMove, ConnectedBox, TakeOver } from '../../../src/lib/company/box';
import { boxesTheCompanySwitchesTo } from '../../../src/lib/company/box-switch';

const serviceKey = 's'.repeat(43);
const readyStandbyKey = 'r'.repeat(43);
const unreadyStandbyKey = 'u'.repeat(43);
const keylessStandbyKey = 'k'.repeat(43);

const service: ConnectedBox = {
	companyID: 'company-a',
	publicKey: serviceKey,
	encryptionKey: serviceKey,
	role: 'service',
	hostName: 'sample-service',
	site: '',
	lastSeenAt: null,
	holdsCompanyKey: true,
	hasAdminAccount: false,
	isReady: true,
	share: null
};
const readyStandby: ConnectedBox = { ...service, publicKey: readyStandbyKey, role: 'standby', hostName: 'sample-standby' };
const unreadyStandby: ConnectedBox = { ...readyStandby, publicKey: unreadyStandbyKey, isReady: false };
const keylessStandby: ConnectedBox = { ...readyStandby, publicKey: keylessStandbyKey, holdsCompanyKey: false };
const lapsedService: ConnectedBox = { ...service, isReady: false };

const automatic: TakeOver = { isAutomatic: true, lapseSeconds: 90 };
const byHand: TakeOver = { isAutomatic: false, lapseSeconds: 90 };
const move: BoxMove = {
	fromBox: serviceKey,
	toBox: readyStandbyKey,
	askedAt: '2026-12-01T00:00:00.000Z',
	isToBoxListening: false,
	stoppedAt: null,
	fromBoxLapsesAt: null
};

describe('the boxes a company is switching to', () => {
	test('is the box a move goes to', () => {
		expect(boxesTheCompanySwitchesTo({ boxes: [service, readyStandby, unreadyStandby], move, takeOver: byHand })).toEqual([readyStandbyKey]);
	});

	test('is every ready standby holding the company key once the service box lapses and take-over is automatic', () => {
		const boxes = [lapsedService, readyStandby, unreadyStandby, keylessStandby];
		expect(boxesTheCompanySwitchesTo({ boxes, move: null, takeOver: automatic })).toEqual([readyStandbyKey]);
	});

	test('is none when the service box lapses but take-over waits for a person', () => {
		expect(boxesTheCompanySwitchesTo({ boxes: [lapsedService, readyStandby], move: null, takeOver: byHand })).toEqual([]);
	});

	test('is none while every box is ready and nothing moves', () => {
		expect(boxesTheCompanySwitchesTo({ boxes: [service, readyStandby], move: null, takeOver: automatic })).toEqual([]);
	});
});
