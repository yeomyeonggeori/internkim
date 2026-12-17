import { error, json, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { assetBucket, readableForSeconds } from '$lib/file-store/address';
import { documentFilePath, isDerivedFileName, originalExtensionOf, watermarkedExtension } from '$lib/data-room/storage-path';
import { watermarkedPDF } from './pdf-watermark';

export type StoredDocumentFile = { id: string; storage_path: string; title: string };

export type DocumentFileAsked = {
	caller: SupabaseClient;
	companyID: string;
	url: URL;
	categoryCodes?: string[];
	viewer: string;
	mayDownload: boolean;
	readableSeconds?: number;
};

const noStore = { 'Cache-Control': 'no-store' };

export function downloadedAt(now: Date): string {
	return `${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function attachmentHeader(fileName: string): string {
	const asciiName = fileName.replace(/[^\x20-\x7E]|["\\]/g, '_');
	return `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export function signedDocumentFile(caller: SupabaseClient, storagePath: string, readableSeconds = readableForSeconds, options?: { download: string }) {
	return caller.storage.from(assetBucket).createSignedUrl(storagePath, readableSeconds, options);
}

export async function documentFileResponse(asked: DocumentFileAsked, documentID: string): Promise<Response> {
	const document = await storedDocumentFile(asked, documentID);
	if (asked.url.searchParams.has('download')) return downloadResponse(asked, document);
	const fileName = asked.url.searchParams.get('fileName');
	if (fileName !== null && !isDerivedFileName(fileName)) error(400, 'use one file name');
	const signed = await signedDocumentFile(asked.caller, documentFilePath(document, fileName), asked.readableSeconds);
	if (signed.error) error(fileName ? 404 : 403, fileName ? 'file not found' : 'original downloads are not permitted');
	return json({ downloadURL: signed.data.signedUrl }, { headers: noStore });
}

async function storedDocumentFile({ caller, companyID, categoryCodes }: DocumentFileAsked, documentID: string): Promise<StoredDocumentFile> {
	if (!z.guid().safeParse(documentID).success) error(404, 'document not found');
	const query = caller.from('company_document').select('id,storage_path,title').eq('company_id', companyID).eq('id', documentID);
	const { data, error: refusal } = await (categoryCodes ? query.in('category_code', categoryCodes) : query.not('category_code', 'is', null)).maybeSingle();
	if (refusal) error(502, 'the document could not be read');
	if (!data?.storage_path) error(404, 'document not found');
	return { id: data.id, storage_path: data.storage_path, title: data.title };
}

async function downloadResponse(asked: DocumentFileAsked, document: StoredDocumentFile): Promise<Response> {
	if (!asked.mayDownload) error(403, 'original downloads are not permitted');
	const extension = originalExtensionOf(document.storage_path) ?? 'bin';
	const fileName = `${document.title}.${extension}`;
	if (extension !== watermarkedExtension) return redirectToSignedFile(asked, document.storage_path, fileName);
	const { data, error: refusal } = await asked.caller.storage.from(assetBucket).download(document.storage_path);
	if (refusal || !data) error(403, 'original downloads are not permitted');
	const stamped = await watermarkedPDF(new Uint8Array(await data.arrayBuffer()), [asked.viewer, downloadedAt(new Date())]).catch(() =>
		error(422, 'this PDF could not be watermarked, so it cannot be downloaded')
	);
	return new Response(new Blob([stamped.slice()], { type: 'application/pdf' }), {
		headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': attachmentHeader(fileName), ...noStore }
	});
}

async function redirectToSignedFile(asked: DocumentFileAsked, storagePath: string, fileName: string): Promise<never> {
	const signed = await signedDocumentFile(asked.caller, storagePath, asked.readableSeconds, { download: fileName });
	if (signed.error) error(403, 'original downloads are not permitted');
	redirect(302, signed.data.signedUrl);
}
