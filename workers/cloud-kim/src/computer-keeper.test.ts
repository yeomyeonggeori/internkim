import { describe, expect, test } from 'bun:test';
import { ComputerKeeper, type ComputerContainer, type KeptStorage } from './computer-keeper';

const minute = 60_000;
const afternoon = Date.UTC(2026, 11, 27, 5, 0);
const updateHour = Date.UTC(2026, 11, 27, 19, 0);

class FakeStorage implements KeptStorage {
	readonly held = new Map<string, unknown>();
	alarmAt: number | null = null;

	async get<Value>(key: string): Promise<Value | undefined> {
		return structuredClone(this.held.get(key)) as Value | undefined;
	}
	async put<Value>(key: string, value: Value): Promise<void> {
		this.held.set(key, structuredClone(value));
	}
	async setAlarm(at: number | Date): Promise<void> {
		this.alarmAt = Number(at);
	}
	async deleteAlarm(): Promise<void> {
		this.alarmAt = null;
	}
	async deleteAll(): Promise<void> {
		this.held.clear();
	}
}

class FakeContainer implements ComputerContainer {
	images: Record<string, string> = { host: 'host@sha256:one' };
	running = false;
	endsWhenAsked = true;
	readonly started: { image: string; identity: string }[] = [];
	readonly signals: number[] = [];
	destroyed = 0;
	private image = '';
	private end: () => void = () => {};

	start(options?: ContainerStartupOptions): void {
		if (this.running) throw new Error('already running');
		if (!options || !('image' in options) || !options.image) throw new Error('no image');
		this.running = true;
		this.image = options.image;
		this.started.push({ image: options.image, identity: options.env?.CLOUD_KIM_BOX_IDENTITY ?? '' });
	}
	monitor(): Promise<void> {
		return new Promise((resolve) => (this.end = resolve));
	}
	async inspect(): Promise<ContainerInfo | null> {
		return this.running ? { image: this.image, labels: {} } : null;
	}
	signal(signal: number): void {
		this.signals.push(signal);
		if (this.endsWhenAsked) this.exit();
	}
	async destroy(): Promise<void> {
		this.destroyed += 1;
		this.exit();
	}
	async setInactivityTimeout(): Promise<void> {}
	exit(): void {
		this.running = false;
		this.end();
	}
}

function keptComputer(startsAt = afternoon) {
	const clock = { now: startsAt };
	const storage = new FakeStorage();
	const container = new FakeContainer();
	const company = { claimsTheBox: true, asked: 0 };
	const isClaimed = async () => {
		company.asked += 1;
		return company.claimsTheBox;
	};
	const keeper = new ComputerKeeper(container, storage, () => Promise.resolve(), isClaimed, () => clock.now);
	const keepAndStart = async () => {
		await keeper.keep();
		await keeper.upkeep();
	};
	return { clock, company, storage, container, keeper, keepAndStart };
}

describe('the computer of a company', () => {
	test('is the box whose public keys were claimed', async () => {
		const { container, keeper, keepAndStart } = keptComputer();
		const claimed = await keeper.publicKeys();
		await keepAndStart();

		const { signingSeed } = JSON.parse(container.started[0]?.identity ?? '{}');
		const privateKey = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', d: signingSeed, x: claimed.publicKey }, 'Ed25519', false, ['sign']);
		const publicKey = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: claimed.publicKey }, 'Ed25519', false, ['verify']);
		const message = new TextEncoder().encode('assertion');
		expect(await crypto.subtle.verify('Ed25519', publicKey, await crypto.subtle.sign('Ed25519', privateKey, message), message)).toBe(true);
	});

	test('comes back as the same box after it stops by itself', async () => {
		const { clock, container, keeper, keepAndStart } = keptComputer();
		await keepAndStart();
		container.exit();
		clock.now += minute;
		await keeper.upkeep();

		expect(container.running).toBe(true);
		expect(container.started).toHaveLength(2);
		expect(container.started[1]?.identity).toBe(container.started[0]?.identity ?? 'none');
	});

	test('is started by the alarm, so whoever asks for it does not wait for the image', async () => {
		const { storage, container, keeper } = keptComputer();
		await keeper.keep();
		expect(container.started).toHaveLength(0);
		expect(storage.alarmAt).toBe(afternoon);
	});

	test('is looked at again a minute later, whatever this look found', async () => {
		const { storage, container, keepAndStart } = keptComputer();
		container.images = {};
		await expect(keepAndStart()).rejects.toThrow('without a host image');
		expect(storage.alarmAt).toBe(afternoon + minute);
	});

	test('takes a new image at the update hour and not in the working day', async () => {
		const { clock, container, keeper, keepAndStart } = keptComputer();
		await keepAndStart();
		container.images = { host: 'host@sha256:two' };
		await keeper.upkeep();
		expect(container.started).toHaveLength(1);

		clock.now = updateHour;
		await keeper.upkeep();
		expect(container.signals).toEqual([15]);
		expect(container.destroyed).toBe(0);
		expect(container.started.map(({ image }) => image)).toEqual(['host@sha256:one', 'host@sha256:two']);

		await keeper.upkeep();
		expect(container.started).toHaveLength(2);
	});

	test('is destroyed when it does not shut down in time', async () => {
		const { clock, container, keeper, keepAndStart } = keptComputer();
		await keepAndStart();
		container.endsWhenAsked = false;
		container.images = { host: 'host@sha256:two' };
		clock.now = updateHour;
		await keeper.upkeep();
		expect(container.destroyed).toBe(1);
		expect(container.started).toHaveLength(2);
	});

	test('is started every ten minutes once it keeps stopping', async () => {
		const { clock, container, keeper, keepAndStart } = keptComputer();
		await keepAndStart();
		for (let look = 0; look < 30; look += 1) {
			container.exit();
			clock.now += minute;
			await keeper.upkeep();
		}
		expect(container.started.length).toBeLessThanOrEqual(8);
		expect(container.started.length).toBeGreaterThan(5);
	});

	test('stays off and forgets its keys once it is removed', async () => {
		const { storage, container, keeper, keepAndStart } = keptComputer();
		await keepAndStart();
		await keeper.remove();
		await keeper.upkeep();

		expect(container.signals).toEqual([15]);
		expect(container.running).toBe(false);
		expect(storage.held.size).toBe(0);
		expect(storage.alarmAt).toBeNull();
	});

	test('is halted within the hour once its box belongs to no company, and keeps its keys', async () => {
		const { clock, company, storage, container, keeper, keepAndStart } = keptComputer();
		const claimed = await keeper.publicKeys();
		await keepAndStart();
		company.claimsTheBox = false;
		clock.now += 59 * minute;
		await keeper.upkeep();
		expect(container.running).toBe(true);

		clock.now += minute;
		await keeper.upkeep();
		expect(container.signals).toEqual([15]);
		expect(container.running).toBe(false);
		expect(storage.alarmAt).toBeNull();
		expect(await keeper.publicKeys()).toEqual(claimed);
	});

	test('is asked about once an hour, not at every look', async () => {
		const { clock, company, keeper, keepAndStart } = keptComputer();
		await keepAndStart();
		for (let look = 0; look < 120; look += 1) {
			clock.now += minute;
			await keeper.upkeep();
		}
		expect(company.asked).toBe(3);
	});
});
