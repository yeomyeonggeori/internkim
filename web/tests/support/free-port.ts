import type { TCPSocketListener } from 'bun';

const portsHandedOut = new Set<number>();

function aListeningProbe(): TCPSocketListener {
	return Bun.listen({ hostname: '0.0.0.0', port: 0, socket: { data() {} } });
}

export function freePort(): number {
	const probes = [aListeningProbe()];
	while (portsHandedOut.has(probes[probes.length - 1].port)) probes.push(aListeningProbe());
	const { port } = probes[probes.length - 1];
	for (const probe of probes) probe.stop(true);
	portsHandedOut.add(port);
	return port;
}
