import { z } from 'zod';
import type { Environment } from '$lib/server/agent-request';
import type { CallingMember } from '$lib/server/member-request';
import { largestMailAttachmentsBytes } from '$lib/mail/mail-size-limit';
import { TransferFailed } from '$lib/file-store/store';
import { materialisedInTheWorkspace, type FileToMaterialise } from '$lib/server/public-api/files';
import { isPrivateHost } from './public-address';
import type { ResendAttachment } from './resend-email';
import { ResendRefusal, refusalWithStatus } from './resend-refusal';

export type FetchFile = (url: string, init: RequestInit) => Promise<Response>;

const fetchTimeoutMilliseconds = 10_000;
const redirectsFollowed = 3;
const defaultContentType = 'application/octet-stream';

const materialisedSchema = z.object({ file: z.object({ path: z.string().min(1) }) });

export async function filesOfAttachments(attachments: ResendAttachment[], fetchFile: FetchFile = fetch): Promise<FileToMaterialise[]> {
	refuseRepeatedNames(attachments);
	const files: FileToMaterialise[] = [];
	let bytesLeft = largestMailAttachmentsBytes;
	for (const attachment of attachments) {
		const file = attachment.content
			? fileOfContent(attachment, attachment.content, bytesLeft)
			: await fileAtAddress(attachment, attachment.path ?? '', bytesLeft, fetchFile);
		bytesLeft -= file.bytes.byteLength;
		files.push(file);
	}
	return files;
}

export async function workspacePathsOf(
	environment: Environment,
	member: CallingMember,
	files: FileToMaterialise[]
): Promise<string[]> {
	const paths: string[] = [];
	for (const file of files) paths.push(await workspacePathOf(environment, member, file));
	return paths;
}

async function workspacePathOf(environment: Environment, member: CallingMember, file: FileToMaterialise): Promise<string> {
	const answer = await materialisedInTheWorkspace(environment, member, file).catch((refusal: unknown) => {
		if (refusal instanceof TransferFailed) throw refusalWithStatus(502, refusal.message);
		throw refusal;
	});
	if (answer.status >= 300) throw refusalWithStatus(answer.status, `The company computer could not keep ${file.filename}: ${JSON.stringify(answer.body)}`);
	const materialised = materialisedSchema.safeParse(answer.body);
	if (!materialised.success) throw refusalWithStatus(502, `The company computer kept ${file.filename} but named no path for it.`);
	return materialised.data.file.path;
}

function nameInTheMessage(attachment: ResendAttachment, fallback: string): string {
	return (attachment.content_id || attachment.filename || fallback).trim();
}

function refuseRepeatedNames(attachments: ResendAttachment[]): void {
	const names = attachments.map((attachment) => nameInTheMessage(attachment, '')).filter((name) => name !== '');
	const repeated = names.find((name, index) => names.indexOf(name) !== index);
	if (repeated) throw new ResendRefusal(422, 'invalid_attachment', `Two attachments are both named \`${repeated}\`; give each its own filename or content_id.`);
}

function fileOfContent(attachment: ResendAttachment, content: string, bytesLeft: number): FileToMaterialise {
	const compact = content.replace(/\s+/g, '');
	if (Math.floor((compact.length * 3) / 4) > bytesLeft) throw tooLargeRefusal();
	return {
		bytes: bytesOfBase64(compact, attachment),
		contentType: attachment.content_type || defaultContentType,
		filename: nameInTheMessage(attachment, '')
	};
}

function bytesOfBase64(content: string, attachment: ResendAttachment): Uint8Array<ArrayBuffer> {
	try {
		return Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
	} catch {
		throw new ResendRefusal(422, 'invalid_attachment', `The content of \`${nameInTheMessage(attachment, 'an attachment')}\` is not a base64 string.`);
	}
}

async function fileAtAddress(attachment: ResendAttachment, address: string, bytesLeft: number, fetchFile: FetchFile): Promise<FileToMaterialise> {
	const response = await responseAt(publicHTTPSAddress(address), fetchFile);
	const url = new URL(response.url || address);
	return {
		bytes: await bytesWithin(response, bytesLeft),
		contentType: attachment.content_type || response.headers.get('content-type') || defaultContentType,
		filename: nameInTheMessage(attachment, decodeURIComponent(url.pathname.split('/').pop() ?? ''))
	};
}

async function responseAt(start: URL, fetchFile: FetchFile): Promise<Response> {
	let address = start;
	for (let redirect = 0; redirect <= redirectsFollowed; redirect++) {
		const response = await fetchOnce(address, fetchFile);
		const location = response.headers.get('location');
		if (response.status < 300 || response.status >= 400 || !location) return answeredOrRefused(response, address);
		address = publicHTTPSAddress(new URL(location, address).href);
	}
	throw new ResendRefusal(422, 'invalid_attachment', `${start.href} redirected more than ${redirectsFollowed} times.`);
}

async function fetchOnce(address: URL, fetchFile: FetchFile): Promise<Response> {
	try {
		return await fetchFile(address.href, { redirect: 'manual', signal: AbortSignal.timeout(fetchTimeoutMilliseconds) });
	} catch (failure) {
		const reason = failure instanceof Error ? failure.message : String(failure);
		throw new ResendRefusal(422, 'invalid_attachment', `Could not fetch ${address.href}: ${reason}`);
	}
}

function answeredOrRefused(response: Response, address: URL): Response {
	if (response.ok) return response;
	throw new ResendRefusal(422, 'invalid_attachment', `Fetching ${address.href} answered ${response.status}.`);
}

function publicHTTPSAddress(address: string): URL {
	const url = URL.canParse(address) ? new URL(address) : null;
	if (!url || url.protocol !== 'https:') {
		throw new ResendRefusal(422, 'invalid_attachment', `An attachment path must be an https URL, and ${address} is not.`);
	}
	if (isPrivateHost(url.hostname)) {
		throw new ResendRefusal(422, 'invalid_attachment', `An attachment path must be a public address, and ${url.hostname} is not.`);
	}
	return url;
}

async function bytesWithin(response: Response, bytesLeft: number): Promise<Uint8Array<ArrayBuffer>> {
	const claimed = Number(response.headers.get('content-length'));
	if (Number.isFinite(claimed) && claimed > bytesLeft) throw tooLargeRefusal();
	const chunks: Uint8Array[] = [];
	let received = 0;
	const reader = response.body?.getReader();
	for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
		received += read.value.byteLength;
		if (received > bytesLeft) {
			await reader?.cancel();
			throw tooLargeRefusal();
		}
		chunks.push(read.value);
	}
	return joined(chunks, received);
}

function joined(chunks: Uint8Array[], length: number): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

function tooLargeRefusal(): ResendRefusal {
	return new ResendRefusal(422, 'validation_error', `The attachments come to more than the ${largestMailAttachmentsBytes} bytes one email may carry.`);
}
