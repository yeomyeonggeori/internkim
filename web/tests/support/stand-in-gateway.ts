import type { Server, ServerWebSocket } from 'bun';
import { companyEventOf, type CompanyEvent } from '../../src/lib/company-event';
import type { HostAnswer, HostCall } from '../../src/lib/host-bridge';
import { HostUnreachableError, ServerOfflineError } from '../../src/lib/host-presence';
import { pingFrame, pongFrame } from '../../../workers/connection-gateway/src/host-protocol';
import { parseServerMessage, routedCallOf, type ServerDelivery } from '../../../workers/connection-gateway/src/routing';

export type HostConnection = {
	call: (call: HostCall) => Promise<HostAnswer>;
	listen: (listener: (event: CompanyEvent) => void) => () => void;
};

type Listener = { memberID: string; hear: (event: CompanyEvent) => void };

export class StandInGateway {
	private readonly server: Server<undefined>;
	private readonly arrival = Promise.withResolvers<void>();
	private readonly waiting = new Map<string, PromiseWithResolvers<HostAnswer>>();
	private readonly listeners = new Set<Listener>();
	private computer: ServerWebSocket<undefined> | null = null;
	readonly deliveries: ServerDelivery[] = [];

	readonly computerIsConnected = this.arrival.promise;

	constructor() {
		this.server = Bun.serve({
			port: 0,
			hostname: '127.0.0.1',
			fetch: (request, server) => (server.upgrade(request, { data: undefined }) ? undefined : new Response(null, { status: 426 })),
			websocket: {
				open: (socket) => {
					this.computer = socket;
					this.arrival.resolve();
				},
				message: (socket, message) => this.hear(socket, String(message)),
				close: (socket) => this.lose(socket)
			}
		});
	}

	get url(): string {
		return `http://127.0.0.1:${this.server.port}`;
	}

	connectionOf({ id: memberID }: { id: string }): HostConnection {
		return {
			call: (call) => this.call(memberID, call),
			listen: (hear) => {
				const listener = { memberID, hear };
				this.listeners.add(listener);
				return () => this.listeners.delete(listener);
			}
		};
	}

	stop(): void {
		this.server.stop(true);
	}

	private async call(memberID: string, { capability, body = {} }: HostCall): Promise<HostAnswer> {
		if (!this.computer) throw new ServerOfflineError();
		const requestID = crypto.randomUUID();
		const answer = Promise.withResolvers<HostAnswer>();
		this.waiting.set(requestID, answer);
		this.computer.send(JSON.stringify(routedCallOf({ kind: 'call', requestID, capability, body }, memberID)));
		return answer.promise;
	}

	private hear(socket: ServerWebSocket<undefined>, message: string): void {
		if (message === pingFrame) {
			socket.send(pongFrame);
			return;
		}
		const said = parseServerMessage(JSON.parse(message));
		if (said?.kind === 'deliver') this.deliver(said);
		if (said?.kind !== 'result') return;
		this.waiting.get(said.requestID)?.resolve({ status: said.status, body: said.body });
		this.waiting.delete(said.requestID);
	}

	private deliver(delivery: ServerDelivery): void {
		this.deliveries.push(delivery);
		const { event, audienceMemberIDs } = delivery;
		const heard = companyEventOf(event);
		if (!heard) return;
		for (const { memberID, hear } of this.listeners) {
			if (audienceMemberIDs?.includes(memberID) ?? true) hear(heard);
		}
	}

	private lose(socket: ServerWebSocket<undefined>): void {
		if (this.computer !== socket) return;
		this.computer = null;
		for (const answer of this.waiting.values()) answer.reject(new HostUnreachableError());
		this.waiting.clear();
	}
}
