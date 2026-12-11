const privateIPv4Ranges: Array<[number, number]> = [
	[0x00000000, 8],
	[0x0a000000, 8],
	[0x64400000, 10],
	[0x7f000000, 8],
	[0xa9fe0000, 16],
	[0xac100000, 12],
	[0xc0000000, 24],
	[0xc0a80000, 16],
	[0xc6120000, 15],
	[0xe0000000, 3]
];

const ipv4Grammar = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isPrivateHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
	if (host === 'localhost' || host.endsWith('.localhost')) return true;
	const ipv4 = ipv4NumberOf(host);
	if (ipv4 !== null) return isPrivateIPv4(ipv4);
	if (host.includes(':')) return isPrivateIPv6(host);
	return false;
}

function ipv4NumberOf(host: string): number | null {
	const octets = ipv4Grammar.exec(host);
	if (!octets) return null;
	return octets.slice(1).reduce((number, octet) => number * 256 + Number(octet), 0);
}

function isPrivateIPv4(address: number): boolean {
	return privateIPv4Ranges.some(([start, prefixLength]) => Math.floor(address / 2 ** (32 - prefixLength)) === Math.floor(start / 2 ** (32 - prefixLength)));
}

function isPrivateIPv6(host: string): boolean {
	if (host === '::' || host === '::1') return true;
	const mappedIPv4 = mappedIPv4NumberOf(host);
	if (mappedIPv4 !== null) return isPrivateIPv4(mappedIPv4);
	const firstGroup = parseInt(host.split(':')[0] || '0', 16);
	const isUniqueLocal = (firstGroup & 0xfe00) === 0xfc00;
	const isLinkLocal = (firstGroup & 0xffc0) === 0xfe80;
	return isUniqueLocal || isLinkLocal;
}

function mappedIPv4NumberOf(host: string): number | null {
	if (!host.startsWith('::ffff:')) return null;
	const mapped = host.slice('::ffff:'.length);
	const dotted = ipv4NumberOf(mapped);
	if (dotted !== null) return dotted;
	const [high, low] = mapped.split(':').map((group) => parseInt(group, 16));
	if (Number.isNaN(high) || Number.isNaN(low)) return null;
	return high * 0x10000 + low;
}
