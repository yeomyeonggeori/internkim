import type { BoxClaimIntent, CompanyBoxes, ConnectedBox, VerifiedBoxAnswer } from '$lib/company/box';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { boxesRead } from '../settings-reads';
import { boxStepOf, isCompanyServed, shortBoxName } from './box-step';
import { connectBox, disconnectBox, placeBox, removeCloudKim, type Boxes } from './host-setup-client';
import type { HostSetupText } from './text';
import { forgetVerifiedBox, verifiedBoxOf } from './verified-box';

type BoxListText = Pick<
	HostSetupText,
	'boxAwaitingCompanyKey' | 'boxAwaitingUnseal' | 'boxFailed' | 'boxNotReady' | 'boxReady' | 'boxShare' | 'cloudKimRemoveFailed' | 'handedCodeRefused' | 'pairingCodeMissing'
>;

const refreshMilliseconds = 5000;
const settledRefreshMilliseconds = 60_000;

const noBoxes: Boxes = {
	boxes: [],
	sealingKey: null,
	hasModelKey: false,
	newestBackupAt: null,
	creditsCanPayForModels: false,
	usesOwnModelKey: true,
	paidBy: 'nothing',
	isPayerChangeWaiting: false,
	isModelKeyOnlyOnTheComputer: false,
	offersCloudKim: false,
	empty: []
};

export class BoxList {
	verified = $state<VerifiedBoxAnswer | null>(null);
	connectingKey = $state('');
	errorMessage = $state('');
	loadError = $state('');
	readAt = $state(Date.now());

	readonly boxes = $derived(boxesRead.value ?? noBoxes);
	readonly hasRead = $derived(boxesRead.value !== undefined);
	readonly isPending = $derived(!this.hasRead && this.loadError === '');
	readonly step = $derived(boxStepOf(this.boxes));
	readonly isServed = $derived(isCompanyServed(this.boxes));
	readonly hasSeveralBoxes = $derived(this.boxes.boxes.length > 1);
	readonly isEveryBoxReady = $derived(this.boxes.boxes.every((box) => box.holdsCompanyKey && box.isReady));

	private readonly text: BoxListText;

	constructor(text: BoxListText) {
		this.text = text;
	}

	keepFresh(): () => void {
		void this.refresh();
		const timer = setInterval(() => this.refreshWhenDue(), refreshMilliseconds);
		return () => clearInterval(timer);
	}

	async refresh(): Promise<boolean> {
		try {
			await boxesRead.read();
			this.readAt = Date.now();
			this.loadError = '';
			return true;
		} catch (error) {
			this.loadError = this.failureOf(error);
			return false;
		}
	}

	show(changed: CompanyBoxes, empty = this.boxes.empty): void {
		boxesRead.remember({ ...changed, empty });
		this.readAt = Date.now();
	}

	readinessOf(box: ConnectedBox): string {
		return box.holdsCompanyKey && box.isReady ? this.text.boxReady : this.text.boxNotReady;
	}

	statusOf(box: ConnectedBox): string {
		if (!box.holdsCompanyKey) {
			return this.boxes.boxes.some((other) => other.holdsCompanyKey) ? this.text.boxAwaitingCompanyKey : this.text.boxAwaitingUnseal;
		}
		if (box.share === null) return '';
		return this.text.boxShare.replace('{percent}', new Intl.NumberFormat(undefined, { style: 'percent' }).format(box.share));
	}

	actionOn(box: ConnectedBox, action: string): string {
		return this.hasSeveralBoxes ? `${action} ${shortBoxName(box.publicKey)}` : action;
	}

	async verify(publicKey: string, pairingCode: string): Promise<void> {
		if (!pairingCode) {
			this.errorMessage = this.text.pairingCodeMissing;
			return;
		}
		await this.whileConnecting(publicKey, async () => {
			this.verified = await verifiedBoxOf(publicKey, pairingCode);
		});
	}

	async connectWithItsOwnCode(publicKey: string, pairingCode: string): Promise<boolean> {
		return this.whileConnecting(publicKey, async () => {
			const answered = await verifiedBoxOf(publicKey, pairingCode);
			if (this.isServed) this.verified = answered;
			else await this.claim(answered, 'add');
		});
	}

	refuseHandedCode(): void {
		this.errorMessage = this.text.handedCodeRefused;
	}

	async confirm(intent: BoxClaimIntent): Promise<void> {
		if (!this.verified) return;
		const confirmed = this.verified;
		await this.whileConnecting(confirmed.publicKey, () => this.claim(confirmed, intent));
		this.verified = null;
	}

	stopsTheAgent(box: ConnectedBox): boolean {
		return !this.boxes.boxes.some((other) => other.publicKey !== box.publicKey && other.holdsCompanyKey);
	}

	async place(box: ConnectedBox, site: string): Promise<void> {
		await placeBox(box, site);
		this.show({ ...this.boxes, boxes: this.boxes.boxes.map((held) => (held.publicKey === box.publicKey ? { ...held, site } : held)) });
	}

	async disconnect(box: ConnectedBox): Promise<void> {
		try {
			if (box.isCloudKim) {
				this.show(await removeCloudKim());
				return;
			}
			await disconnectBox(box, this.stopsTheAgent(box));
			await boxesRead.refresh();
			this.readAt = Date.now();
		} catch (error) {
			toast.error(this.failureOf(error, box.isCloudKim ? this.text.cloudKimRemoveFailed : this.text.boxFailed));
		}
	}

	private async claim(box: VerifiedBoxAnswer, intent: BoxClaimIntent): Promise<void> {
		this.show(await connectBox(box.publicKey, box.ticket, intent), []);
		forgetVerifiedBox();
	}

	private refreshWhenDue(): void {
		const isSettled = this.step === 'connected' && !this.hasSeveralBoxes && this.isEveryBoxReady;
		if (isSettled && Date.now() - this.readAt < settledRefreshMilliseconds) return;
		void this.refresh();
	}

	private async whileConnecting(publicKey: string, work: () => Promise<void>): Promise<boolean> {
		this.connectingKey = publicKey;
		this.errorMessage = '';
		try {
			await work();
			return true;
		} catch (error) {
			this.errorMessage = this.failureOf(error);
			return false;
		} finally {
			this.connectingKey = '';
		}
	}

	private failureOf(error: unknown, failed = this.text.boxFailed): string {
		return userFacingFailure('settings setup box connection request failed', error, { failed });
	}
}
