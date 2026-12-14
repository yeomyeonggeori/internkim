export type PageSocket = {
	readonly isOpen: boolean;
	send: (message: string) => void;
	close: () => void;
	whenMessage: (listener: (data: unknown) => void) => void;
	whenClosed: (listener: () => void) => void;
};

export async function joinedSocket(socket: WebSocket): Promise<PageSocket> {
	await new Promise<void>((resolve, reject) => {
		socket.addEventListener('open', () => resolve(), { once: true });
		socket.addEventListener('error', () => reject(new Error('the connection to the browser page was refused')), { once: true });
	});
	return {
		get isOpen() {
			return socket.readyState === WebSocket.OPEN;
		},
		send: (message) => socket.send(message),
		close: () => socket.close(),
		whenMessage: (listener) => socket.addEventListener('message', (message) => listener(message.data)),
		whenClosed: (listener) => socket.addEventListener('close', () => listener())
	};
}
