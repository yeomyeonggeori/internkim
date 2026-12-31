import type { CompanyCredits } from '$lib/company/credits';
import { isTheKeyPayingDuringASubscription } from './billing-payer-change';
import { boxesRead, companyCreditsRead, companyFileStorageRead, companyInvoicesRead } from './settings-reads';

export class BillingState {
	hasLoadFailed = $state(false);
	haveInvoicesFailed = $state(false);
	hasFileStorageFailed = $state(false);

	private hasPayerChangeFailed = $state(false);

	readonly credits = $derived(companyCreditsRead.value);
	readonly invoices = $derived(companyInvoicesRead.value?.invoices);
	readonly unbilledSeats = $derived(companyInvoicesRead.value?.unbilledSeats);
	readonly fileStorage = $derived(companyFileStorageRead.value);
	readonly isPayerChangeWaiting = $derived(boxesRead.value?.isPayerChangeWaiting ?? (this.hasPayerChangeFailed ? null : undefined));

	load(): void {
		void this.loadCredits(() => companyCreditsRead.read());
		void this.loadInvoices();
		void this.loadFileStorage();
	}

	reload(): void {
		void this.loadCredits(() => companyCreditsRead.refresh());
	}

	private async loadCredits(readCredits: () => Promise<CompanyCredits>): Promise<void> {
		try {
			const loaded = await readCredits();
			this.hasLoadFailed = false;
			if (isTheKeyPayingDuringASubscription(loaded)) void this.loadPayerChange();
		} catch (failure) {
			console.warn('the company credits could not be read', failure);
			this.hasLoadFailed = true;
		}
	}

	private async loadPayerChange(): Promise<void> {
		try {
			await boxesRead.read();
		} catch (failure) {
			console.warn('whether the company computer waits to change what pays for AI could not be read', failure);
			this.hasPayerChangeFailed = true;
		}
	}

	private async loadInvoices(): Promise<void> {
		try {
			await companyInvoicesRead.read();
		} catch (failure) {
			console.warn('the company invoices could not be read', failure);
			this.haveInvoicesFailed = true;
		}
	}

	private async loadFileStorage(): Promise<void> {
		try {
			await companyFileStorageRead.read();
		} catch (failure) {
			console.warn('what the company keeps in file storage could not be read', failure);
			this.hasFileStorageFailed = true;
		}
	}
}
