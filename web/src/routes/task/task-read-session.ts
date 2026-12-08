export type TaskReadContext = { scope: string; windowKey: string; generation: number };
export type TaskReadTicket = TaskReadContext & { loadID: number };

export function readCoversWrite(readGeneration: number, heardGeneration: number, currentGeneration: number): boolean {
	return readGeneration >= heardGeneration && readGeneration === currentGeneration;
}

export function createTaskReadSession() {
	let scope = '';
	let windowKey = '';
	let loadID = 0;
	return {
		select(nextScope: string, nextWindowKey: string): void {
			if (scope !== nextScope || windowKey !== nextWindowKey) loadID++;
			scope = nextScope;
			windowKey = nextWindowKey;
		},
		invalidate(): void { loadID++; },
		start(generation: number): TaskReadTicket { return { loadID: ++loadID, scope, windowKey, generation }; },
		owns(ticket: TaskReadTicket): boolean { return ticket.loadID === loadID && ticket.scope === scope && ticket.windowKey === windowKey; },
		isCurrent(ticket: TaskReadTicket, generation: number): boolean {
			return this.owns(ticket) && ticket.generation === generation;
		}
	};
}
