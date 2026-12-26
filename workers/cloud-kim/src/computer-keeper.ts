import { freshBoxIdentity, identityDocumentOf, type BoxIdentity, type BoxPublicKeys } from './box-identity';
import { nextStep, startsStillRecent } from './upkeep';

export type KeptStorage = Pick<DurableObjectStorage, 'setAlarm' | 'deleteAlarm' | 'deleteAll'> & {
	get<Value>(key: string): Promise<Value | undefined>;
	put<Value>(key: string, value: Value): Promise<void>;
};

export type ComputerContainer = Pick<
	Container,
	'running' | 'images' | 'start' | 'monitor' | 'inspect' | 'signal' | 'destroy' | 'setInactivityTimeout'
>;

export type ComputerState = {
	isKept: boolean;
	isRunning: boolean;
	lastStartedAt: number | null;
};

const machine = { vcpu: 1, memoryMib: 2048, diskMb: 16_000 };
const terminationSignal = 15;
const upkeepIntervalMilliseconds = 60_000;
const inactivityMilliseconds = 60 * 60_000;
const shutdownMilliseconds = 60_000;
const claimCheckMilliseconds = 60 * 60_000;

export class ComputerKeeper {
	constructor(
		private readonly container: ComputerContainer,
		private readonly storage: KeptStorage,
		private readonly wait: (milliseconds: number) => Promise<unknown>,
		private readonly isClaimed: (identity: BoxIdentity) => Promise<boolean>,
		private readonly now: () => number = Date.now
	) {}

	async publicKeys(): Promise<BoxPublicKeys> {
		return (await this.identity()).publicKeys;
	}

	async keep(): Promise<void> {
		await this.storage.put('isKept', true);
		await this.storage.setAlarm(this.now());
	}

	async state(): Promise<ComputerState> {
		return {
			isKept: await this.isKept(),
			isRunning: this.container.running,
			lastStartedAt: (await this.starts()).at(-1) ?? null
		};
	}

	async upkeep(): Promise<void> {
		if (!(await this.isKept())) return;
		await this.storage.setAlarm(this.now() + upkeepIntervalMilliseconds);
		await this.keepRunning();
		if (await this.wasLetGo()) await this.halt();
	}

	private async keepRunning(): Promise<void> {
		const step = nextStep({
			isRunning: this.container.running,
			runningImage: (await this.container.inspect())?.image ?? '',
			releasedImage: this.releasedImage(),
			recentStarts: await this.starts(),
			now: this.now()
		});
		if (step === 'wait') return;
		if (step === 'replace') await this.shutDown();
		await this.start();
	}

	async remove(): Promise<void> {
		await this.halt();
		await this.storage.deleteAll();
	}

	async resumeAfterRestart(): Promise<void> {
		if (this.container.running) await this.container.setInactivityTimeout(inactivityMilliseconds);
	}

	private async start(): Promise<void> {
		const identity = await this.identity();
		const startedAt = this.now();
		await this.storage.put('starts', [...startsStillRecent(await this.starts(), startedAt), startedAt]);
		this.container.start({
			image: this.releasedImage(),
			instance: machine,
			enableInternet: true,
			env: { CLOUD_KIM_BOX_IDENTITY: identityDocumentOf(identity) }
		});
		await this.container.setInactivityTimeout(inactivityMilliseconds);
	}

	private async wasLetGo(): Promise<boolean> {
		const askedAt = (await this.storage.get<number>('claimAskedAt')) ?? 0;
		if (this.now() - askedAt < claimCheckMilliseconds) return false;
		const isClaimed = await this.isClaimed(await this.identity());
		await this.storage.put('claimAskedAt', this.now());
		return !isClaimed;
	}

	private async halt(): Promise<void> {
		await this.storage.put('isKept', false);
		await this.storage.deleteAlarm();
		await this.shutDown();
	}

	private async shutDown(): Promise<void> {
		if (!this.container.running) return;
		const ended = this.container.monitor().then(
			() => true,
			() => true
		);
		this.container.signal(terminationSignal);
		const hasEnded = await Promise.race([ended, this.wait(shutdownMilliseconds).then(() => false)]);
		if (!hasEnded) await this.container.destroy();
	}

	private releasedImage(): string {
		const image = this.container.images.host;
		if (!image) throw new Error('this worker was deployed without a host image');
		return image;
	}

	private async identity(): Promise<BoxIdentity> {
		const kept = await this.storage.get<BoxIdentity>('identity');
		if (kept) return kept;
		const drawn = await freshBoxIdentity();
		await this.storage.put('identity', drawn);
		return drawn;
	}

	private async isKept(): Promise<boolean> {
		return (await this.storage.get<boolean>('isKept')) ?? false;
	}

	private async starts(): Promise<number[]> {
		return (await this.storage.get<number[]>('starts')) ?? [];
	}
}
