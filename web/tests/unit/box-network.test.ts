import { describe, expect, test } from 'bun:test';
import { networkOf } from '../../src/lib/server/box-network';

describe('the network an address belongs to', () => {
	test.each([
		['198.51.100.7', { family: 'ipv4', network: '198.51.100.7' }],
		['2001:db8:0:1:ba27:ebff:fe12:3456', { family: 'ipv6', network: '2001:db8:0:1::/64' }],
		['2001:DB8::1:0:0:0:9', { family: 'ipv6', network: '2001:db8:0:1::/64' }],
		['2001:db8::9', { family: 'ipv6', network: '2001:db8:0:0::/64' }],
		['::ffff:198.51.100.7', { family: 'ipv4', network: '198.51.100.7' }],
		['cloud-kim', null]
	] as const)('%s', (address, network) => {
		expect(networkOf(address)).toEqual(network);
	});
});
