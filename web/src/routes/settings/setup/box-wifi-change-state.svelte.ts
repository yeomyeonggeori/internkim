import type { ConnectedBox, WifiChangeStatus } from '$lib/company/box';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { changeBoxWifiNetwork, fetchWifiChangeStatus } from './box-wifi-client';
import type { HostSetupText } from './text';

type WifiChangeText = Pick<HostSetupText, 'boxFailed' | 'wifiConnectedTo' | 'wifiJoined' | 'wifiNotConnected'>;

const refreshMilliseconds = 5000;

export class BoxWifiChangeState {
	status = $state<WifiChangeStatus | null>(null);
	loadError = $state('');
	sent = $state<{ requestID: string; ssid: string } | null>(null);

	readonly isOffered = $derived(
		this.status !== null && (this.status.scannedAt !== null || this.status.pendingRequestID !== null || this.status.outcome !== null)
	);
	readonly isApplying = $derived(Boolean(this.status?.pendingRequestID));
	readonly hasFailed = $derived(!this.isApplying && this.status?.outcome?.result === 'failed');
	readonly networks = $derived(
		[...(this.status?.nearbyNetworks ?? [])].sort((first, second) => second.signalPercent - first.signalPercent)
	);
	readonly connection = $derived(this.status ? this.connectionIn(this.status) : '');

	private readonly boxNow: () => ConnectedBox;
	private readonly text: WifiChangeText;

	constructor(boxNow: () => ConnectedBox, text: WifiChangeText) {
		this.boxNow = boxNow;
		this.text = text;
	}

	keepFresh(): () => void {
		void this.refresh();
		const timer = setInterval(() => {
			if (this.status === null || this.isApplying) void this.refresh();
		}, refreshMilliseconds);
		return () => clearInterval(timer);
	}

	async refresh(): Promise<void> {
		const sentBeforeReading = this.sent;
		try {
			const status = await fetchWifiChangeStatus(this.boxNow());
			if (this.sent === sentBeforeReading) this.status = status;
			this.loadError = '';
		} catch (error) {
			this.loadError = this.failureOf(error);
		}
	}

	async change(ssid: string, password: string): Promise<boolean> {
		try {
			const { requestID, status } = await changeBoxWifiNetwork(this.boxNow(), { ssid, password });
			this.sent = { requestID, ssid };
			this.status = status;
			return true;
		} catch (error) {
			toast.error(this.failureOf(error));
			return false;
		}
	}

	private connectionIn({ outcome, scannedAt, nearbyNetworks }: WifiChangeStatus): string {
		const joined = outcome?.result === 'joined' ? outcome : null;
		if (joined && (scannedAt === null || Date.parse(joined.reportedAt) > Date.parse(scannedAt))) {
			return this.sent?.requestID === joined.requestID ? this.connectedTo(this.sent.ssid) : this.text.wifiJoined;
		}
		const connected = nearbyNetworks.find((network) => network.isConnected);
		if (connected) return this.connectedTo(connected.ssid);
		if (nearbyNetworks.some((network) => network.isConnected === false)) return this.text.wifiNotConnected;
		return joined ? this.text.wifiJoined : '';
	}

	private connectedTo(ssid: string): string {
		return this.text.wifiConnectedTo.replace('{network}', () => ssid);
	}

	private failureOf(error: unknown): string {
		return userFacingFailure('settings setup box wifi change request failed', error, { failed: this.text.boxFailed });
	}
}
