import { reachAfterReturning } from '$lib/notifications/permission-return';
import { sendTestNotification } from '$lib/notifications/self-test';
import {
	reachability,
	startBeingReached,
	stopBeingReached,
	type Reachability
} from '$lib/notifications/subscribe';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { notificationReachabilityRead } from './settings-reads';
import type { companySettingsText } from './text';

type NotificationReachText = Pick<
	(typeof companySettingsText)['ko'],
	| 'notifyLoadFailed'
	| 'notifyFailed'
	| 'notifyTestTitle'
	| 'notifyTestBody'
	| 'notifyTestNoDevice'
	| 'notifyTestSent'
	| 'notifyTestFailed'
>;

export class NotificationReach {
	current = $state<Reachability>(notificationReachabilityRead.value ?? 'off');
	isLoading = $state(notificationReachabilityRead.value === undefined);
	hasFailed = $state(false);
	isSwitching = $state(false);
	isTesting = $state(false);
	isBlockedDialogOpen = $state(false);

	private readonly text: NotificationReachText;
	private isDisposed = false;

	constructor(text: NotificationReachText) {
		this.text = text;
	}

	async load(): Promise<void> {
		const shown = this.current;
		try {
			const next = await notificationReachabilityRead.read();
			if (!this.isDisposed && !this.isSwitching && this.current === shown) this.current = next;
		} catch {
			if (this.isDisposed) return;
			this.hasFailed = true;
			toast.error(this.text.notifyLoadFailed);
		} finally {
			if (!this.isDisposed) this.isLoading = false;
		}
	}

	dispose(): void {
		this.isDisposed = true;
	}

	async switchOver(): Promise<void> {
		this.isSwitching = true;
		try {
			if (this.current === 'blocked' && (await reachability()) === 'blocked') {
				this.isBlockedDialogOpen = true;
				return;
			}
			this.hold(this.current === 'on' ? await stopBeingReached() : await startBeingReached());
		} catch (error) {
			toast.error(userFacingFailure('settings notifications request failed', error, { failed: this.text.notifyFailed }));
		} finally {
			this.isSwitching = false;
		}
	}

	async claimAfterReturning(): Promise<void> {
		try {
			const next = await reachAfterReturning();
			if (this.isDisposed || next !== 'on') return;
			this.hold(next);
			this.isBlockedDialogOpen = false;
		} catch {
			if (!this.isDisposed) toast.error(this.text.notifyFailed);
		}
	}

	async sendTest(): Promise<void> {
		this.isTesting = true;
		try {
			const { reached } = await sendTestNotification(this.text.notifyTestTitle, this.text.notifyTestBody);
			if (reached === 0) toast.error(this.text.notifyTestNoDevice);
			else toast.success(this.text.notifyTestSent);
		} catch (error) {
			toast.error(userFacingFailure('settings notifications request failed', error, { failed: this.text.notifyTestFailed }));
		} finally {
			this.isTesting = false;
		}
	}

	private hold(next: Reachability): void {
		this.current = next;
		notificationReachabilityRead.remember(next);
	}
}
