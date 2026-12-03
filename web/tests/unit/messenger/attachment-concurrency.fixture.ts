import { mock } from 'bun:test';

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let active = 0;
let peakActive = 0;
const waiters: Array<() => void> = [];

mock.module('$lib/messenger/cache-scope', () => ({ onMessengerCacheReset: () => () => {} }));
mock.module('$lib/supabase', () => ({ isSupabaseConfigured: () => true, projectURL: () => 'https://project.example.com' }));
mock.module('$lib/messenger/kept-attachment', () => ({ keptAssetPathOf: () => 'company/shared/transfer/digest' }));
mock.module('$lib/messenger/messenger-api', () => ({ copyAttachmentForReading: async () => ({ address: 'unused' }) }));
mock.module('$lib/messenger/attachment-files', () => ({
	isKeptAsFile: () => false,
	keptAttachmentFile: async () => '',
	keepAttachmentFile: async () => {},
	forgetAttachmentFile: async () => {},
	forgetAttachmentFiles: async () => {}
}));
mock.module('$lib/transfer/company-transfer', () => ({
	readableForSeconds: 60 * 60,
	signedForReading: async (url: string) => {
		active += 1;
		peakActive = Math.max(peakActive, active);
		await new Promise<void>((resolve) => waiters.push(resolve));
		active -= 1;
		return `signed:${url}`;
	}
}));

const { attachmentSource } = await import('../../../src/lib/stores/attachment-source.svelte');

const batch = Array.from({ length: 10 }, (_, index) => ({
	url: `file-${index}`,
	filename: `file-${index}.pdf`,
	contentType: 'application/pdf',
	sizeBytes: 10,
	digest: `digest-${index}`
}));

attachmentSource.wants(batch);
await nextTurn();

const firstWaveActive = active;
const statusesWhileQueued = batch.map((item) => attachmentSource.status(item.url));

// Release one active load while waiters are queued, then synchronously enqueue a new
// attachment before the woken waiter's microtask runs to verify the `while` slot guard
// never allows active loads to exceed maxConcurrentOpens (4).
const interloper = {
	url: 'file-interloper',
	filename: 'interloper.pdf',
	contentType: 'application/pdf',
	sizeBytes: 10,
	digest: 'digest-interloper'
};
const releaseOne = waiters.shift();
releaseOne?.();
attachmentSource.wants([interloper]);
await nextTurn();

while (waiters.length > 0 || active > 0) {
	const release = waiters.splice(0);
	for (const done of release) done();
	await nextTurn();
}

const resolved = [...batch, interloper].map((item) => attachmentSource.openable(item.url));

console.log(JSON.stringify({ firstWaveActive, peakActive, statusesWhileQueued, resolvedCount: resolved.filter(Boolean).length }));
