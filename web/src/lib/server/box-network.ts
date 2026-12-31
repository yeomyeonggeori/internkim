import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

export type AnnouncedNetwork = { family: 'ipv4' | 'ipv6'; network: string };

const ipv4Schema = z.ipv4();
const ipv6Schema = z.ipv6();
const ipv6GroupCount = 8;
const networkGroupCount = 4;
const mappedIPv4Prefix = '0:0:0:0:0:ffff';

export function networkOf(address: string): AnnouncedNetwork | null {
	if (ipv4Schema.safeParse(address).success) return { family: 'ipv4', network: address };
	if (!ipv6Schema.safeParse(address).success) return null;
	const groups = ipv6GroupsOf(address);
	if (groups.slice(0, 6).join(':') === mappedIPv4Prefix) {
		return { family: 'ipv4', network: groups.slice(6).flatMap(bytesOfGroup).join('.') };
	}
	return { family: 'ipv6', network: `${groups.slice(0, networkGroupCount).join(':')}::/64` };
}

function ipv6GroupsOf(address: string): string[] {
	const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
	const [head, tail] = canonical.split('::');
	const leading = head ? head.split(':') : [];
	const trailing = tail ? tail.split(':') : [];
	const zeros = Array.from({ length: ipv6GroupCount - leading.length - trailing.length }, () => '0');
	return [...leading, ...zeros, ...trailing];
}

function bytesOfGroup(group: string): number[] {
	const value = Number.parseInt(group, 16);
	return [value >> 8, value & 0xff];
}

export async function keepNetworkOf(client: SupabaseClient, publicKey: string, address: string, now: Date): Promise<void> {
	const announced = networkOf(address);
	if (!announced) return;
	const { error } = await client
		.from('empty_box_network')
		.upsert({ public_key: publicKey, ...announced, announced_at: now.toISOString() }, { onConflict: 'public_key,family' });
	if (error) throw new Error(`keeping the network box ${publicKey} announced from: ${error.message}`);
}
