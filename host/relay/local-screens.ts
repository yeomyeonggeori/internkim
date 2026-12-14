import type { PageSocket } from './page-socket';

export const localScreensPath = '/browser-screens/';

const largestScreenMessageBytes = 32 * 1024 * 1024;
const joiningPatienceMilliseconds = 20_000;

export type ScreenBeingWatched = { screenURL: string; joined: Promise<PageSocket>; giveUp: () => void };

type ShownSide = { screenID: string; hear: (data: unknown) => void; hearClosed: () => void };

type ScreenServer = { upgrade: (request: Request, options: { data: ShownSide }) => boolean };

export class LocalScreens {
	private readonly waiting = new Map<string, PromiseWithResolvers<PageSocket>>();

	constructor(private readonly port: number) {}

	watch(screenID: string): ScreenBeingWatched {
		const joining = Promise.withResolvers<PageSocket>();
		const joined = joining.promise.finally(() => clearTimeout(patience));
		joined.catch(() => undefined);
		this.waiting.set(screenID, joining);
		const giveUp = () => {
			this.waiting.delete(screenID);
			joining.reject(new Error('the browser did not show its screen'));
		};
		const patience = setTimeout(giveUp, joiningPatienceMilliseconds);
		return { screenURL: `ws://127.0.0.1:${this.port}${localScreensPath}${screenID}`, joined, giveUp };
	}

	upgrade(request: Request, server: ScreenServer): Response | undefined {
		const screenID = new URL(request.url).pathname.slice(localScreensPath.length);
		if (!this.waiting.has(screenID)) return new Response('nobody is waiting to watch that screen', { status: 404 });
		const isUpgraded = server.upgrade(request, { data: { screenID, hear: () => undefined, hearClosed: () => undefined } });
		return isUpgraded ? undefined : new Response('a screen is shown over a websocket', { status: 400 });
	}

	readonly websocket: Bun.WebSocketHandler<ShownSide> = {
		maxPayloadLength: largestScreenMessageBytes,
		open: (socket) => {
			const joining = this.waiting.get(socket.data.screenID);
			this.waiting.delete(socket.data.screenID);
			if (!joining) return socket.close();
			joining.resolve(pageSocketOver(socket));
		},
		message: (socket, message) => socket.data.hear(typeof message === 'string' ? message : message.toString('utf8')),
		close: (socket) => socket.data.hearClosed()
	};
}

function pageSocketOver(socket: Bun.ServerWebSocket<ShownSide>): PageSocket {
	return {
		get isOpen() {
			return socket.readyState === WebSocket.OPEN;
		},
		send: (message) => void socket.send(message),
		close: () => socket.close(),
		whenMessage: (listener) => {
			socket.data.hear = listener;
		},
		whenClosed: (listener) => {
			socket.data.hearClosed = listener;
		}
	};
}
