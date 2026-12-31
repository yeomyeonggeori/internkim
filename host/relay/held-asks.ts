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
		const running = this.running.get(key) ?? this.start(key, work, rememberedMilliseconds);
		const heldLongEnough = Bun.sleep(this.holdMilliseconds).then(() => null);
		const answer = await Promise.race([running.answered, heldLongEnough]);
		if (!answer) return { status: 200, body: { transfer: { state: 'pending', ...running.moved } } };
		if (answer.status !== 200) this.forget(key, running);
		return answer;
	}

	private start(key: string, work: AskedWork, rememberedMilliseconds: number): Running {
		const moved = { copiedBytes: 0, totalBytes: 0 };
		const answered = work((copiedBytes, totalBytes) => void Object.assign(moved, { copiedBytes, totalBytes }))
			.then((result) => ({ status: 200, body: { transfer: { state: 'ready', ...result } } }), refusalAnswerOf);
		const running = { moved, answered };
		this.running.set(key, running);
		void answered.then(() => {
			if (rememberedMilliseconds === 0) this.forget(key, running);
			else setTimeout(() => this.forget(key, running), rememberedMilliseconds).unref();
		});
		return running;
	}

	private forget(key: string, running: Running): void {
		if (this.running.get(key) === running) this.running.delete(key);
	}
}

export function refusalAnswerOf(failure: unknown): Answered {
	const status = failure instanceof TransferFailed && failure.status >= 400 ? failure.status : 502;
	return { status, body: { error: reasonOf(failure) } };
}