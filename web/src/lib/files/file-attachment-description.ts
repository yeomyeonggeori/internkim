import { formatReceivedBytes } from '$lib/components/channel/channel-attachments';
import type { DownloadProgress } from './download-progress.svelte';

export function receivingDescription(receivingLabel: string, progress: DownloadProgress, knownSizeBytes: number): string {
	const totalBytes = progress.totalBytes > 0 ? progress.totalBytes : knownSizeBytes;
	if (progress.receivedBytes <= 0 && totalBytes <= 0) return receivingLabel;
	return `${receivingLabel} · ${formatReceivedBytes(progress.receivedBytes, totalBytes)}`;
}
