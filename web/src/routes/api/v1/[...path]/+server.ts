import { environmentOf, type Environment } from '$lib/server/agent-request';
import { callingMember, type CallingMember } from '$lib/server/member-request';
import { createServerTiming } from '$lib/server/server-timing';
import { theAppAddressAnswering } from '$lib/server/company-host-redirect';
import { baseCatalogAnswer, liveParameter, toolReachableBy } from '$lib/server/public-api/catalog';
import { callCompany } from '$lib/server/public-api/company-call';
import {
	companyPictureFormats,
	companyPictureMegabytes,
	companyPicturePath,
	isCompanyPictureFormat,
	refusalOfCompanyPictureSize
} from '$lib/company/company-picture';
import { companyPictureKind } from '$lib/server/public-api/asset-address';
import { companyPictureWritten } from '$lib/server/public-api/company-picture-keep';
import { memberPicturePath } from '$lib/profile/member-picture';
import { keepTheMemberPicture } from '$lib/server/public-api/member-picture-keep';
import {
	AssetStoreRefused,
	assetStoreCredentialsOf,
	contentTypeOffered,
	dropFileFromTheBucket,
	filenameOffered,
	keepFileInTheBucket,
	materialisedInTheWorkspace,
	mayWriteAFile,
	type FileToMaterialise,
	oversizeRefusal,
	sizeTheHeaderClaims,
} from '$lib/server/public-api/files';
import { apiRequestCapability, toolCalledByMember, toolPreviewedByMember } from '$lib/server/public-api/tool-call';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { Refusal } from '$lib/server/public-api/refusal';

const filesPath = '/files';
const catalogHeader = 'X-INTERNKIM-CATALOG';

export const fallback: RequestHandler = async ({ request, url, params, platform }) => {
	const timing = createServerTiming();
	const environment = environmentOf(platform);
	const path = `/${params.path}`;
	const member = await timing.measure('auth', () => callingMember(request, environment));

	if (request.method === 'POST' && path === filesPath) {
		return timing.attach(await timing.measure('files', () => keepThenMaterialise(request, url, environment, member)));
	}
	if (path === companyPicturePath && request.method === 'POST') {
		return timing.attach(await timing.measure('picture', () => keepTheCompanyPicture(request, environment, member)));
	}
	if (path === companyPicturePath && request.method === 'DELETE') {
		return timing.attach(await timing.measure('picture', () => forgetTheCompanyPicture(member)));
	}
	if (path === memberPicturePath && request.method === 'POST') {
		return timing.attach(await timing.measure('picture', () => keepTheMemberPicture(request, environment, member)));
	}
	if (request.method === 'GET' && !asksForTheLiveSet(url)) {
		const answered = discoveryAnswer(path, member);
		if (answered) return timing.attach(answered);
	}
	const previewed = previewedToolName(request.method, path);
	if (previewed) {
		return timing.attach(await timing.measure('preview', () => previewHere(request, member, previewed)));
	}

	const invoked = invokedToolName(request.method, path);
	if (invoked) {
		return timing.attach(
			await timing.measure('tool', () =>
				runHere(request, url, environment, member, invoked, platform?.context?.waitUntil.bind(platform.context))
			)
		);
	}
	return timing.attach(await timing.measure('host', () => carryToTheCompany(request, url, environment, member, path)));
};

function invokedToolName(method: string, path: string): string | null {
	if (method !== 'POST') return null;
	const named = path.match(/^\/tools\/([^/]+)\/invoke$/);
	return named ? named[1] : null;
}

function previewedToolName(method: string, path: string): string | null {
	if (method !== 'POST') return null;
	const named = path.match(/^\/tools\/([^/]+)\/target$/);
	return named ? named[1] : null;
}

async function previewHere(request: Request, member: CallingMember, name: string): Promise<Response> {
	const payload = await payloadOf(request);
	if (!payload) error(400, 'this call carried a body that is not a json object');
	const answered = await toolPreviewedByMember(member, name, payload);
	return json(answered.body, { status: answered.status });
}

async function runHere(
	request: Request,
	url: URL,
	environment: Environment,
	member: CallingMember,
	name: string,
	backgroundWork?: (work: Promise<unknown>) => void
): Promise<Response> {
	const payload = await payloadOf(request);
	if (!payload) error(400, 'this call carried a body that is not a json object');

	const place = { environment, appAddress: theAppAddressAnswering(environment, url), backgroundWork };
	const answered = await toolCalledByMember(place, member, name, payload, queryTheCompanySees(url));
	return json(answered.body, { status: answered.status });
}

function discoveryAnswer(path: string, member: CallingMember): Response | null {
	if (path === '/tools') return catalogResponse(baseCatalogAnswer(member.permission), 200);
	if (!path.startsWith('/tools/')) return null;
	const name = path.slice('/tools/'.length);
	if (name === '' || name.includes('/')) return null;
	const descriptor = toolReachableBy(name, member.permission);
	if (!descriptor) return catalogResponse({ error: 'not found' }, 404);
	return catalogResponse(descriptor, 200);
}

async function carryToTheCompany(
	request: Request,
	url: URL,
	environment: Environment,
	member: CallingMember,
	path: string
): Promise<Response> {
	const payload = await payloadOf(request);
	if (!payload) error(400, 'this call carried a body that is not a json object');

	const answer = await callCompany(environment, member.companyID, apiRequestCapability, {
		method: request.method,
		path,
		query: queryTheCompanySees(url),
		permission: member.permission,
		requester: member.email,
		payload
	});
	return json(answer.body, { status: answer.status });
}

async function keepThenMaterialise(
	request: Request,
	url: URL,
	environment: Environment,
	member: CallingMember
): Promise<Response> {
	if (!mayWriteAFile(member.permission)) {
		error(403, 'this token may only read, and putting a file somewhere is a write');
	}
	const claimed = sizeTheHeaderClaims(request);
	const claimedRefusal = claimed === null ? null : oversizeRefusal(claimed);
	if (claimedRefusal) error(413, claimedRefusal);

	const bytes = new Uint8Array(await request.arrayBuffer());
	if (bytes.byteLength === 0) error(400, 'this call carried no file');
	const refusal = oversizeRefusal(bytes.byteLength);
	if (refusal) error(413, refusal);

	const answer = await materialisedOrRefused(environment, member, {
		bytes,
		contentType: contentTypeOffered(request),
		filename: filenameOffered(url)
	});
	return json(answer.body, { status: answer.status });
}

async function materialisedOrRefused(environment: Environment, member: CallingMember, offered: FileToMaterialise) {
	try {
		return await materialisedInTheWorkspace(environment, member, offered);
	} catch (refusal) {
		if (refusal instanceof AssetStoreRefused) error(502, refusal.message);
		throw refusal;
	}
}

async function keptOrRefused(
	environment: Environment,
	companyID: string,
	kind: string,
	bytes: Uint8Array<ArrayBuffer>,
	contentType: string
) {
	try {
		return await keepFileInTheBucket(assetStoreCredentialsOf(environment), companyID, kind, bytes, contentType);
	} catch (refusal) {
		if (refusal instanceof AssetStoreRefused) error(502, refusal.message);
		throw refusal;
	}
}

async function keepTheCompanyPicture(
	request: Request,
	environment: Environment,
	member: CallingMember
): Promise<Response> {
	if (!mayWriteAFile(member.permission)) {
		error(403, 'this token may only read, and a company picture is a write');
	}
	const picture = await pictureOffered(request);
	const bytes = new Uint8Array(await picture.arrayBuffer());
	if (bytes.byteLength === 0) error(400, 'this call carried no picture');
	const tooBig = refusalOfCompanyPictureSize(bytes.byteLength);
	if (tooBig) error(413, `this picture is ${tooBig}, over the ${companyPictureMegabytes}MB a company picture may be`);
	const contentType = picture.type.trim();
	if (!isCompanyPictureFormat(contentType)) {
		error(400, `a company picture is one of ${companyPictureFormats.join(', ')}`);
	}

	const kept = await keptOrRefused(environment, member.companyID, companyPictureKind, bytes, contentType);
	try {
		return json({ profileImageURL: await companyPictureWrittenFor(member, kept.path) }, { status: 200 });
	} catch (refusal) {
		if (!kept.wasAlreadyKept) {
			await dropFileFromTheBucket(assetStoreCredentialsOf(environment), kept.path).catch(() => undefined);
		}
		throw refusal;
	}
}

async function forgetTheCompanyPicture(member: CallingMember): Promise<Response> {
	if (member.permission === 'read') {
		error(403, 'this token may only read, and taking the company picture down is a write');
	}
	return json({ profileImageURL: await companyPictureWrittenFor(member, null) }, { status: 200 });
}

async function pictureOffered(request: Request): Promise<File> {
	const form = await request.formData().catch(() => null);
	if (!form) error(400, 'a company picture arrives as multipart/form-data in a file field');
	const offered = form.get('file');
	if (!(offered instanceof File)) {
		error(400, 'a company picture arrives as multipart/form-data in a file field');
	}
	return offered;
}

async function companyPictureWrittenFor(
	member: CallingMember,
	path: string | null
): Promise<string | null> {
	try {
		return await companyPictureWritten(member.caller, path);
	} catch (refusal) {
		if (refusal instanceof Refusal) error(refusal.status, refusal.message);
		throw refusal;
	}
}

async function payloadOf(request: Request): Promise<Record<string, unknown> | null> {
	if (request.method === 'GET' || request.method === 'HEAD') return {};
	const written = await request.text();
	if (written.trim() === '') return {};
	try {
		const parsed: unknown = JSON.parse(written);
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
		return parsed as Record<string, unknown>;
	} catch {
		return null;
	}
}

function asksForTheLiveSet(url: URL): boolean {
	return url.searchParams.get(liveParameter) === 'true';
}

function queryTheCompanySees(url: URL): string {
	const parameters = new URLSearchParams(url.search);
	parameters.delete(liveParameter);
	return parameters.toString();
}

function catalogResponse(document: unknown, status: number): Response {
	return json(document, { status, headers: { [catalogHeader]: 'base' } });
}
