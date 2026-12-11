import { describe, expect, test } from 'bun:test';
import type { ConnectedBox } from '../../../src/lib/company/box';
import { boxesTheCompanySwitchesTo } from '../../../src/lib/company/box-switch';

const serviceKey = 's'.repeat(43);
const readyStandbyKey = 'r'.repeat(43);
const unreadyStandbyKey = 'u'.repeat(43);
const keylessStandbyKey = 'k'.repeat(43);

const service: ConnectedBox = {
	companyID: 'company-a',
	publicKey: serviceKey,
	encryptionKey: serviceKey,
	holdsTheCompany: true,
	hostName: 'sample-service',
	site: '',
	lastSeenAt: null,
	holdsCompanyKey: true,
	hasAdminAccount: false,
	isReady: true,
	share: null
};
const readyStandby: ConnectedBox = { ...service, publicKey: readyStandbyKey, holdsTheCompany: false, hostName: 'sample-standby' };
const unreadyStandby: ConnectedBox = { ...readyStandby, publicKey: unreadyStandbyKey, isReady: false };
const keylessStandby: ConnectedBox = { ...readyStandby, publicKey: keylessStandbyKey, holdsCompanyKey: false };
const lapsedService: ConnectedBox = { ...service, isReady: false };

describe('the boxes a company is switching to', () => {
	test('is every ready standby holding the company key once the service box lapses', () => {
		const boxes = [lapsedService, readyStandby, unreadyStandby, keylessStandby];
		expect(boxesTheCompanySwitchesTo({ boxes })).toEqual([readyStandbyKey]);
	});

	test('is none while every box is ready', () => {
		expect(boxesTheCompanySwitchesTo({ boxes: [service, readyStandby] })).toEqual([]);
	});
});
