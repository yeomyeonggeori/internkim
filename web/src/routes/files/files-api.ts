import { z } from 'zod';
import { callCompanyApp } from '$lib/host-bridge';
import { isSupabaseConfigured } from '$lib/supabase';
import { FilesReadError } from './files-read-error';
import {
	openedThroughTheHost,
	stagedInTheStore,
	takenThroughTheHost,
	type TransferProgress
} from '$lib/transfer/company-transfer';

export type WorkspaceRootKind = 'personal';

export type WorkspaceRoot = {
	id: string;
	label: string;
	agentPath: string;
	kind: WorkspaceRootKind;
};

export type WorkspaceEntry = {
	name: string;
	agentPath: string;
	isDirectory: boolean;
	size: number;
	entryCount?: number;
	modifiedAt: string;
};

async function failedResponseMessage(response: Response): Promise<string> {
	const body = (await response.text()).trim();
	if (!body || body.startsWith('<') || body.length > 200) {
		return `${response.status} ${response.statusText}`.trim();
	}
	return body;
}

export async function fetchWorkspaceRoots(): Promise<WorkspaceRoot[]> {
	if (isSupabaseConfigured()) {
		const answered = await askTheCompanyApp('person.files.roots', {});
		return (answered as { roots?: WorkspaceRoot[] }).roots ?? [];
	}
	const response = await fetch('/files/api/roots', { credentials: 'include' });
	if (!response.ok) throw new FilesReadError(await failedResponseMessage(response), response.status);
	const payload = (await response.json()) as { roots: WorkspaceRoot[] };
	return payload.roots ?? [];
}

export async function listWorkspaceDirectory(path: string): Promise<WorkspaceEntry[]> {
	if (isSupabaseConfigured()) {
		const answered = await askTheCompanyApp('person.files.list', { path });
		return (answered as { entries?: WorkspaceEntry[] }).entries ?? [];
	}
	const response = await fetch(`/files/api/list?path=${encodeURIComponent(path)}`, { credentials: 'include' });
	if (!response.ok) throw new FilesReadError(await failedResponseMessage(response), response.status);
	const payload = (await response.json()) as { entries: WorkspaceEntry[] };
	return payload.entries ?? [];
}

export function workspaceDownloadURL(path: string): string {
	return `/files/api/download?path=${encodeURIComponent(path)}`;
}

export function isWorkspaceOnTheCompanyComputer(): boolean {
	return isSupabaseConfigured();
}

export function workspaceFileForReading(entry: WorkspaceEntry, onProgress?: TransferProgress): Promise<string> {
	return openedThroughTheHost('person.files.download', { path: entry.agentPath }, onProgress);
}

export type UploadProgress = (sentBytes: number, totalBytes: number) => void;

export function stageWorkspaceFile(file: File, onProgress?: UploadProgress): Promise<string> {
	return stagedInTheStore(file, file.type || 'application/octet-stream', onProgress);
}

const takenFileSchema = z.object({ file: z.object({ path: z.string() }) });

export async function takeStagedFile(object: string, directoryPath: string, file: File): Promise<string> {
	const taken = await takenThroughTheHost('person.files.upload', { object, directoryPath, filename: file.name });
	return takenFileSchema.parse(taken).file.path;
}

export async function uploadWorkspaceFiles(directoryPath: string, files: File[], onProgress: UploadProgress): Promise<void> {
	const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
	let finishedBytes = 0;
	for (const file of files) {
		const object = await stageWorkspaceFile(file, (sentBytes) => onProgress(finishedBytes + sentBytes, totalBytes));
		await takeStagedFile(object, directoryPath, file);
		finishedBytes += file.size;
	}
}

async function askTheCompanyApp(capability: string, body: Record<string, unknown>): Promise<unknown> {
	const answer = await callCompanyApp({ capability, body });
	if (answer.status >= 400) throw new FilesReadError(companyAppErrorMessage(answer.body), answer.status);
	return answer.body;
}

function companyAppErrorMessage(body: unknown): string {
	if (typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string') {
		return (body as { error: string }).error;
	}
	return '';
}
