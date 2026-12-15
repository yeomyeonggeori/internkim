import { pictureFileEveryBrowserShows } from '$lib/files/heic-picture';
import { cleanPictureOf } from '$lib/images/clean-picture';
import { stagedInTheStore } from '$lib/transfer/company-transfer';
import { refusalOfCompanyPictureSize } from './company-picture';
import { companySettings, saveCompanySettings } from './company-settings';
import { isSupabaseConfigured } from '$lib/supabase';

export type CompanyProfileImage = { name: string; readableURL: string };

const companyPictureBounds = { maxDimension: 1024, quality: 0.9 };

export async function companyPictureOf(chosen: File): Promise<File> {
	return cleanPictureOf(await pictureFileEveryBrowserShows(chosen), companyPictureBounds);
}

export function refusalOfCompanyPicture(file: File): string {
	return refusalOfCompanyPictureSize(file.size);
}

export async function loadCompanyProfileImage(): Promise<CompanyProfileImage> {
	if (!isSupabaseConfigured()) return { name: '', readableURL: '' };
	const settings = await companySettings();
	return { name: settings.name, readableURL: settings.profileImageURL ?? '' };
}

export async function saveCompanyProfileImage(file: File): Promise<string> {
	const settings = await saveCompanySettings({ profileImage: await stagedInTheStore(file, file.type) });
	return settings.profileImageURL ?? '';
}

export async function forgetCompanyProfileImage(): Promise<void> {
	await saveCompanySettings({ profileImage: '' });
}
