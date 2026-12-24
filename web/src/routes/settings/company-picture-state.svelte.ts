import { companyPictureMegabytes } from '$lib/company/company-picture';
import {
	companyPictureOf,
	forgetCompanyProfileImage,
	refusalOfCompanyPicture,
	saveCompanyProfileImage
} from '$lib/company/profile-image';
import { userFacingFailure } from '$lib/user-facing-failure';
import { toast } from 'svelte-sonner';
import { companyProfileImageRead } from './settings-reads';
import type { companySettingsText } from './text';

type CompanyPictureText = Pick<
	(typeof companySettingsText)['ko'],
	| 'companyPictureFailed'
	| 'companyPictureLoadFailed'
	| 'companyPictureRemoved'
	| 'companyPictureSaved'
	| 'companyPictureTooBigTemplate'
>;

const pictureReusableForMilliseconds = 50 * 60 * 1000;

function rememberedPictureURL(): string | undefined {
	const remembered = companyProfileImageRead.value;
	if (!remembered || Date.now() - remembered.readAt >= pictureReusableForMilliseconds) return undefined;
	return remembered.readableURL;
}

function addressOf(signedURL: string): string {
	return signedURL.split('?')[0];
}

export class CompanyPictureState {
	readableURL = $state(rememberedPictureURL() ?? '');
	isPicturePending = $state(rememberedPictureURL() === undefined);
	isNamePending = $state(companyProfileImageRead.value === undefined);
	isBusy = $state(false);
	loadError = $state('');

	readonly name = $derived(companyProfileImageRead.value?.name ?? '');

	private readonly text: CompanyPictureText;

	constructor(text: CompanyPictureText) {
		this.text = text;
	}

	async load(): Promise<void> {
		const shown = this.readableURL;
		try {
			const loaded = await companyProfileImageRead.read();
			if (this.readableURL === shown && addressOf(loaded.readableURL) !== addressOf(shown)) this.readableURL = loaded.readableURL;
		} catch (failure) {
			this.loadError = userFacingFailure('the company picture could not be loaded', failure, { failed: this.text.companyPictureLoadFailed });
		} finally {
			this.isNamePending = false;
			this.isPicturePending = false;
		}
	}

	async change(chosen: File): Promise<void> {
		this.isBusy = true;
		try {
			const picture = await companyPictureOf(chosen);
			const tooBig = refusalOfCompanyPicture(picture);
			if (tooBig) {
				toast.error(this.refusalOf(tooBig));
				return;
			}
			this.show(await saveCompanyProfileImage(picture));
			toast.success(this.text.companyPictureSaved);
		} catch (failure) {
			toast.error(userFacingFailure('the company picture could not be saved', failure, { failed: this.text.companyPictureFailed }));
		} finally {
			this.isBusy = false;
		}
	}

	async remove(): Promise<void> {
		this.isBusy = true;
		try {
			await forgetCompanyProfileImage();
			this.show('');
			toast.success(this.text.companyPictureRemoved);
		} catch (failure) {
			toast.error(userFacingFailure('the company picture could not be removed', failure, { failed: this.text.companyPictureFailed }));
		} finally {
			this.isBusy = false;
		}
	}

	private show(changedURL: string): void {
		this.readableURL = changedURL;
		companyProfileImageRead.remember({ name: this.name, readableURL: changedURL, readAt: Date.now() });
	}

	private refusalOf(size: string): string {
		return this.text.companyPictureTooBigTemplate.replace('{megabytes}', String(companyPictureMegabytes)).replace('{size}', size);
	}
}
