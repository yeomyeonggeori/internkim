import { environmentOf, type Environment } from '$lib/server/agent-request';
import { callingMember, type CallingMember } from '$lib/server/member-request';
import { createServerTiming } from '$lib/server/server-timing';
import { theAppAddressAnswering } from '$lib/server/company-host-redirect';
import { baseCatalogAnswer, isKeptInTheApp, liveParameter, toolReachableBy } from '$lib/server/public-api/catalog';
import { callCompany } from '$lib/server/public-api/company-call';
import { memberPicturePath } from '$lib/profile/member-picture';
import { keepMemberPicture } from '$lib/server/public-api/picture-keep';
import { TransferFailed } from '$lib/file-store/store';
import {
	contentTypeOffered,
	filenameOffered,
	materialisedInTheWorkspace,
	mayWriteAFile,
	type FileToMaterialise,
	oversizeRefusal,
	sizeTheHeaderClaims,
} from '$lib/server/public-api/files';
import { apiRequestCapability, toolCalledByMember, toolPreviewedByMember } from '$lib/server/public-api/tool-call';
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { Refusal } from '$lib/server/public-api/refusal';

const memberPictureSchema = z.object({ storagePath: z.string().min(1) });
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
	if (path === memberPicturePath && request.method === 'POST') {
		return timing.attach(await timing.measure('picture', () => keepTheMemberPicture(request, member)));
	}
	if (request.method === 'GET' && !asksForTheLiveSet(url)) {
		const answered = discoveryAnswer(path, member);
		if (answered) return timing.attach(answered);
	}
	const previewed = previewedToolName(request.method, path);
	if (previewed) {
		return timing.attach(await timing.measure('preview', () => previewHere(request, environment, member, previewed)));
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

async function previewHere(request: Request, environment: Environment, member: CallingMember, name: string): Promise<Response> {
	const payload = await payloadOf(request);
	if (!payload) error(400, 'this call carried a body that is not a json object');
	const answered = await toolPreviewedByMember(environment, member, name, payload);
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
	if (path === '/tools') return catalogResponse(baseCatalogAnswer(member.permission, member.isConnectedClient), 200);
	if (!path.startsWith('/tools/')) return null;
	const name = path.slice('/tools/'.length);
	if (name === '' || name.includes('/')) return null;
	const descriptor = toolReachableBy(name, member.permission);
	if (!descriptor || (member.isConnectedClient && isKeptInTheApp(name))) return catalogResponse({ error: 'not found' }, 404);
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
		if (refusal instanceof TransferFailed) error(502, refusal.message);
		throw refusal;
	}
}

async function keepTheMemberPicture(request: Request, member: CallingMember): Promise<Response> {
	if (!mayWriteAFile(member.permission)) error(403, 'this token may only read, and keeping a picture is a write');
	const asked = memberPictureSchema.safeParse(await payloadOf(request));
	if (!asked.success) error(400, 'a member picture is named by the storagePath it was uploaded to');
	try {
		return json({ kept: await keepMemberPicture(member, asked.data.storagePath) });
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
