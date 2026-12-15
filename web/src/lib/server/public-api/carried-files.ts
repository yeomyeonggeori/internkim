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

const carriedWorkspaceFileSchema = z.object({
	workspacePath: z.string().min(1),
	filename: z.string().optional(),
	contentBase64: z.string(),
	sha256: z.string().optional()
});

const carriedTransportSchema = z.object({
	transport: z
		.object({
			openedFiles: z.array(openedFileSchema).optional(),
			workspaceFiles: z.array(carriedWorkspaceFileSchema).optional()
		})
		.optional()
});

type OpenedFile = z.infer<typeof openedFileSchema>;

type CarriedWorkspaceFile = z.infer<typeof carriedWorkspaceFileSchema>;

export type CarriedFile = { path: string; filename: string; sizeBytes: number; bytes: () => Promise<Uint8Array> };

export function filesCarriedBy(payload: Record<string, unknown>, storeProjectURL: string): CarriedFile[] {
	const carried = carriedTransportSchema.safeParse(payload);
	if (!carried.success) throw new Error(`the files this call carried are not readable: ${carried.error.message}`);
	const transport = carried.data.transport;
	return [
		...(transport?.openedFiles ?? []).map((file) => fileAtItsAddress(file, storeProjectURL)),
		...(transport?.workspaceFiles ?? []).map(fileCarriedInTheCall)
	];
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

function fileCarriedInTheCall(file: CarriedWorkspaceFile): CarriedFile {
	const padding = file.contentBase64.endsWith('==') ? 2 : file.contentBase64.endsWith('=') ? 1 : 0;
	return {
		path: file.workspacePath,
		filename: file.filename ?? file.workspacePath,
		sizeBytes: (file.contentBase64.length * 3) / 4 - padding,
		bytes: async () => Uint8Array.from(atob(file.contentBase64), (character) => character.charCodeAt(0))
	};
}
