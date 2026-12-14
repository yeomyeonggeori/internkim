import { TransferFailed, type TransferProgress } from '../../web/src/lib/file-store/store';
import { reasonOf } from './failure';

export type Answered = { status: number; body: unknown };

export type AskedWork = (progress: TransferProgress) => Promise<Record<string, unknown>>;

type Running = { moved: { copiedBytes: number; totalBytes: number }; answered: Promise<Answered> };

const heldMilliseconds = 1_000;

export class HeldAsks {
	private readonly running = new Map<string, Running>();

	constructor(private readonly holdMilliseconds: number = heldMilliseconds) {}

	async ask(key: string, work: AskedWork, rememberedMilliseconds = 0): Promise<Answered> {
		const { answered, moved } = this.running.get(key) ?? this.start(key, work, rememberedMilliseconds);
		const heldLongEnough = Bun.sleep(this.holdMilliseconds).then(() => null);
		return (await Promise.race([answered, heldLongEnough])) ?? { status: 200, body: { transfer: { state: 'pending', ...moved } } };
	}

	private start(key: string, work: AskedWork, rememberedMilliseconds: number): Running {
		const moved = { copiedBytes: 0, totalBytes: 0 };
		const answered = work((copiedBytes, totalBytes) => void Object.assign(moved, { copiedBytes, totalBytes }))
			.then((result) => ({ status: 200, body: { transfer: { state: 'ready', ...result } } }), refusalAnswerOf)
			.finally(() => {
				if (rememberedMilliseconds === 0) this.running.delete(key);
				else setTimeout(() => this.running.delete(key), rememberedMilliseconds).unref();
			});
		const running = { moved, answered };
		this.running.set(key, running);
		return running;
	}
}

function refusalAnswerOf(failure: unknown): Answered {
	const status = failure instanceof TransferFailed && failure.status >= 400 ? failure.status : 502;
	return { status, body: { error: reasonOf(failure) } };
}
