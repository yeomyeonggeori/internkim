import { describe, expect, test } from 'bun:test';
import { isPrivateHost } from '../../../../src/lib/server/email-api/public-address';

function hostOf(address: string): string {
	return new URL(address).hostname;
}

describe('an address an attachment may be fetched from', () => {
	test('is refused when it names this machine or a private network', () => {
		for (const address of [
			'https://localhost/a.png',
			'https://files.localhost/a.png',
			'https://127.0.0.1/a.png',
			'https://0x7f.1/a.png',
			'https://10.1.2.3/a.png',
			'https://172.20.0.1/a.png',
			'https://192.168.1.1/a.png',
			'https://169.254.169.254/latest',
			'https://[::1]/a.png',
			'https://[fd00::1]/a.png',
			'https://[fe80::1]/a.png',
			'https://[::ffff:127.0.0.1]/a.png'
		]) {
			expect([address, isPrivateHost(hostOf(address))]).toEqual([address, true]);
		}
	});

	test('is taken when it is public', () => {
		for (const address of ['https://example.com/a.png', 'https://8.8.8.8/a.png', 'https://172.32.0.1/a.png', 'https://[2606:4700::1111]/a.png']) {
			expect([address, isPrivateHost(hostOf(address))]).toEqual([address, false]);
		}
	});
});
