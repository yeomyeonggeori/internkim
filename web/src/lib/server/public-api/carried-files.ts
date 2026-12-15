import { z } from 'zod';
import { InputRefused } from './refusal';

const signedAssetPath = '/storage/v1/object/sign/asset/';

const openedFileSchema = z.object({
	path: z.string().min(1),
	filename: z.string().min(1),
	contentType: z.string(),
	sizeBytes: z.number().int().nonnegative(),
	address: z.string().min(1)
});

const carriedTransportSchema = z.object({
	transport: z.object({ openedFiles: z.array(openedFileSchema).optional() }).optional()
});

type OpenedFile = z.infer<typeof openedFileSchema>;

export type CarriedFile = { path: string; filename: string; sizeBytes: number; bytes: () => Promise<Uint8Array> };

export function filesCarriedBy(payload: Record<string, unknown>, storeProjectURL: string): CarriedFile[] {
	const carried = carriedTransportSchema.safeParse(payload);
	if (!carried.success) throw new Error(`the files this call carried are not readable: ${carried.error.message}`);
	return (carried.data.transport?.openedFiles ?? []).map((file) => fileAtItsAddress(file, storeProjectURL));
}

function fileAtItsAddress(file: OpenedFile, storeProjectURL: string): CarriedFile {
	return { path: file.path, filename: file.filename, sizeBytes: file.sizeBytes, bytes: () => bytesTheStoreSigned(file, storeProjectURL) };
}

async function bytesTheStoreSigned(file: OpenedFile, storeProjectURL: string): Promise<Uint8Array> {
	if (!file.address.startsWith(`${storeProjectURL.replace(/\/+$/, '')}${signedAssetPath}`)) {
		throw new InputRefused(`${file.path} names an address this company's store did not sign`);
	}
	const response = await fetch(file.address);
	if (!response.ok) throw new InputRefused(`${file.path} could not be read from the company's store, which answered ${response.status}`);
	return new Uint8Array(await response.arrayBuffer());
}
