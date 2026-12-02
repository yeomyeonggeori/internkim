import type { SupabaseClient } from '@supabase/supabase-js';
import { decodeJwt, errors, importJWK, jwtVerify } from 'jose';
import { z } from 'zod';
import { companyComputerName } from '$lib/company/host-setup';
import { base64URLOf } from '$lib/company/seal-to-box';
import {
	adminPasswordOutcomeSchema,
	boxConfigurationSchema,
	boxKeySchema,
	boxRoleSchema,
	keptBackupManifestSchema,
	keptBaseBackupSchema,
	nearbyNetworkListSchema,
	sealedSecretSchema,
	wifiOutcomeSchema,
	boxMoveOutcomeSchema,
	walPositionSchema,
	type BoxConfiguration,
	type BoxMove,
	type BoxMoveOutcome,
	type LogPosition,
	type BoxShareReport,
	type BoxPlacement,
	type BoxRole,
	type TakeOver,
	type CompanyBoxes,
	type ConnectedBox,
	type EmptyBox,
	type KeptBackupDocument,
	type SealedSecret,
	type SharePlacement
} from '$lib/company/box';
import type { Environment } from './agent-request';
import { type BoxAwaitingByBothKeys, boxesAwaitingByBothKeys } from './box-company-key-earlier-releases';
import { standbyBoxesShortOf, targetAStandbyTakes } from './box-release-target';
import {
	controlPlane,
	hashOf,
	hostSessionOfCompany,
	type HostSession,
	type SigningCredentials
} from './control-plane';
import { creditsCanPayForModels, modelKeyReportOf } from './credits-can-pay';
import { isAModelKeyHeld, isPayerChangeWaiting, payerOfTheModels, payerRunning } from '$lib/company/credits-contract';

export const boxAssertionAudience = 'internkim-box';
const boxAssertionLifetime = '2m';
const emptyBoxFreshMilliseconds = 10 * 60 * 1000;
const emptyBoxesListed = 10;
const pairingCodeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pairingCodeLength = 8;
const pairingCodeLifetimeMilliseconds = 15 * 60 * 1000;
const boxColumns = 'public_key, company_id, encryption_key, role, host_name, site, settings, sealed_company_key, last_seen_at';

export class BoxRefused extends Error {
	constructor(
		message: string,
		readonly status: 400 | 404 | 409 | 429 = 409
	) {
		super(message);
	}
}

export type BoxAnnounced =
	| { isClaimed: true }
	| { isClaimed: false; pairingCode?: string; pairingCodeExpiresAt?: string };

type VerificationOutcome = 'verified' | 'claimed' | 'wrong_code' | 'no_live_code' | 'no_live_ticket' | 'too_many_attempts';

export async function boxKeyOfAssertion(assertion: string): Promise<string | null> {
	const publicKey = claimedBoxKeyOf(assertion);
	if (!publicKey) return null;
	const verifyingKey = await importJWK({ kty: 'OKP', crv: 'Ed25519', x: publicKey }, 'EdDSA');
	try {
		await jwtVerify(assertion, verifyingKey, {
			issuer: publicKey,
			audience: boxAssertionAudience,
			algorithms: ['EdDSA'],
			maxTokenAge: boxAssertionLifetime,
			requiredClaims: ['iat', 'exp']
		});
		return publicKey;
	} catch (failure) {
		if (failure instanceof errors.JOSEError) return null;
		throw failure;
	}
}

function claimedBoxKeyOf(assertion: string): string | null {
	try {
		const claimed = boxKeySchema.safeParse(decodeJwt(assertion).iss);
		return claimed.success ? claimed.data : null;
	} catch (failure) {
		if (failure instanceof errors.JOSEError) return null;
		throw failure;
	}
}

export type BoxAnnouncement = {
	publicKey: string;
	encryptionKey: string;
	publicAddress: string;
	wantsPairingCode: boolean;
	hostName?: string;
	pairingPageAddresses?: string[];
};

export async function announceBox(
	client: SupabaseClient,
	announcement: BoxAnnouncement,
	now: Date = new Date()
): Promise<BoxAnnounced> {
	const { publicKey } = announcement;
	if (await boxOfPublicKey(client, publicKey)) return { isClaimed: true };
	const { error } = await client.from('empty_box').upsert(
		{
			public_key: publicKey,
			encryption_key: announcement.encryptionKey,
			public_address: announcement.publicAddress,
			host_name: announcement.hostName ?? null,
			pairing_page_addresses: announcement.pairingPageAddresses ?? [],
			announced_at: now.toISOString()
		},
		{ onConflict: 'public_key' }
	);
	if (error) throw new Error(`announcing box ${publicKey}: ${error.message}`);
	if (!announcement.wantsPairingCode && (await holdsLivePairingCode(client, publicKey, now))) {
		return { isClaimed: false };
	}
	return { isClaimed: false, ...(await issuePairingCode(client, publicKey, now)) };
}

async function holdsLivePairingCode(client: SupabaseClient, publicKey: string, now: Date): Promise<boolean> {
	const { data, error } = await client
		.from('empty_box')
		.select('pairing_code_expires_at')
		.eq('public_key', publicKey)
		.single<{ pairing_code_expires_at: string | null }>();
	if (error) throw new Error(`pairing code of box ${publicKey}: ${error.message}`);
	return data.pairing_code_expires_at !== null && Date.parse(data.pairing_code_expires_at) > now.getTime();
}

async function issuePairingCode(
	client: SupabaseClient,
	publicKey: string,
	now: Date
): Promise<{ pairingCode: string; pairingCodeExpiresAt: string }> {
	const pairingCode = freshPairingCode();
	const pairingCodeExpiresAt = new Date(now.getTime() + pairingCodeLifetimeMilliseconds).toISOString();
	const { error } = await client
		.from('empty_box')
		.update({
			pairing_code_hash: await hashOf(normalizedPairingCode(pairingCode)),
			pairing_code_expires_at: pairingCodeExpiresAt,
			wrong_pairing_codes: 0
		})
		.eq('public_key', publicKey);
	if (error) throw new Error(`pairing code of box ${publicKey}: ${error.message}`);
	return { pairingCode, pairingCodeExpiresAt };
}

function freshPairingCode(): string {
	const symbols = [...crypto.getRandomValues(new Uint8Array(pairingCodeLength))].map(
		(byte) => pairingCodeAlphabet[byte % pairingCodeAlphabet.length]
	);
	return `${symbols.slice(0, 4).join('')}-${symbols.slice(4).join('')}`;
}

function normalizedPairingCode(typed: string): string {
	return typed.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

function freshSince(now: Date): string {
	return new Date(now.getTime() - emptyBoxFreshMilliseconds).toISOString();
}

export async function emptyBoxesAt(
	client: SupabaseClient,
	publicAddress: string,
	now: Date = new Date()
): Promise<EmptyBox[]> {
	const { data, error } = await client
		.from('empty_box')
		.select('public_key, announced_at, host_name, pairing_page_addresses')
		.eq('public_address', publicAddress)
		.gte('announced_at', freshSince(now))
		.order('announced_at', { ascending: false })
		.limit(emptyBoxesListed);
	if (error) throw new Error(`empty boxes at ${publicAddress}: ${error.message}`);
	return data.map((row) => ({
		publicKey: row.public_key,
		announcedAt: row.announced_at,
		hostName: row.host_name,
		pairingPageAddresses: row.pairing_page_addresses
	}));
}

export type VerifiedBox = {
	ticket: string;
	publicKey: string;
	hostName: string | null;
	publicAddress: string;
};

export async function verifyBoxCode(
	client: SupabaseClient,
	companyID: string,
	publicKey: string,
	pairingCode: string,
	now: Date = new Date()
): Promise<VerifiedBox> {
	const ticket = base64URLOf(crypto.getRandomValues(new Uint8Array(32)));
	const { data, error } = await client
		.rpc('verify_box_pairing_code', {
			claiming_company: companyID,
			box_key: publicKey,
			code_hash: await hashOf(normalizedPairingCode(pairingCode)),
			ticket_hash: await claimTicketHashOf(ticket),
			fresh_since: freshSince(now)
		})
		.single<{ outcome: VerificationOutcome; host_name: string | null; public_address: string | null }>();
	if (error) throw new Error(`verifying box ${publicKey}: ${error.message}`);
	refuseUnless(data.outcome, 'verified');
	return { ticket, publicKey, hostName: data.host_name, publicAddress: data.public_address ?? '' };
}

export type ClaimIntent = 'add' | 'replace';

export async function claimBox(
	client: SupabaseClient,
	companyID: string,
	publicKey: string,
	ticket: string,
	intent: ClaimIntent,
	now: Date = new Date()
): Promise<BoxRole> {
	const { data, error } = await client
		.rpc('claim_empty_box', {
			claiming_company: companyID,
			box_key: publicKey,
			ticket_hash: await claimTicketHashOf(ticket),
			fresh_since: freshSince(now),
			is_replacing: intent === 'replace'
		})
		.single<{ outcome: VerificationOutcome; given_role: string | null }>();
	if (error) throw new Error(`claiming box ${publicKey}: ${error.message}`);
	refuseUnless(data.outcome, 'claimed');
	return boxRoleSchema.parse(data.given_role);
}

function claimTicketHashOf(ticket: string): Promise<string> {
	return hashOf(`claim-ticket:${ticket}`);
}

const refusalOfOutcome: Record<Exclude<VerificationOutcome, 'verified' | 'claimed'>, [string, 409 | 429]> = {
	too_many_attempts: ['too many wrong codes from this company; try again in an hour', 429],
	no_live_code: ['that box shows no code right now; wait a minute and use the one it shows next', 409],
	wrong_code: ['that is not the code the box shows', 409],
	no_live_ticket: ['that confirmation has expired; enter the code the box shows now', 409]
};

function refuseUnless(outcome: VerificationOutcome, expected: 'verified' | 'claimed'): void {
	if (outcome === expected) return;
	if (outcome === 'verified' || outcome === 'claimed') throw new Error(`the record answered ${outcome}`);
	throw new BoxRefused(...refusalOfOutcome[outcome]);
}

export async function releaseBox(client: SupabaseClient, companyID: string, publicKey: string): Promise<boolean> {
	const { data, error } = await client
		.from('box')
		.delete()
		.eq('company_id', companyID)
		.eq('public_key', publicKey)
		.select('public_key');
	if (error) throw new Error(`releasing box ${publicKey} of ${companyID}: ${error.message}`);
	return data.length > 0;
}

export async function releaseBoxOfKey(client: SupabaseClient, publicKey: string): Promise<boolean> {
	const box = await boxOfPublicKey(client, publicKey);
	if (!box) return false;
	return releaseBox(client, box.companyID, publicKey);
}

export async function claimBoxWithConnectionFile(
	client: SupabaseClient,
	publicKey: string,
	encryptionKey: string,
	connectionKey: string
): Promise<string | null> {
	const { data, error } = await client.rpc('claim_box_with_connection_file', {
		connection_key_hash: await hashOf(connectionKey),
		connection_agent_name: companyComputerName,
		box_key: publicKey,
		box_encryption_key: encryptionKey
	});
	if (error) throw new Error(`claiming box ${publicKey}: ${error.message}`);
	return z.uuid().nullable().parse(data);
}

const legacySealedModelKeySchema = z.object({
	ephemeralPublicKey: boxKeySchema,
	nonce: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
	ciphertext: z.string().regex(/^[A-Za-z0-9_-]+$/).max(4096)
}).strict();

const heldModelKeySchema = z.union([sealedSecretSchema, legacySealedModelKeySchema]);

type HeldModelKey = z.infer<typeof heldModelKeySchema>;

const wifiChangeSchema = z.object({
	requestID: z.uuid(),
	sealed: sealedSecretSchema,
	requestedAt: z.iso.datetime({ offset: true })
}).strict();

const adminPasswordSettingSchema = z.object({
	settingID: z.uuid(),
	sealed: sealedSecretSchema,
	requestedAt: z.iso.datetime({ offset: true })
}).strict();

const nearbyNetworksSettingSchema = z.object({
	networks: nearbyNetworkListSchema,
	scannedAt: z.iso.datetime({ offset: true })
}).strict();

const boxSettingsSchema = z.object({
	wifiChange: wifiChangeSchema.optional(),
	wifiOutcome: wifiOutcomeSchema.optional(),
	nearbyNetworks: nearbyNetworksSettingSchema.optional(),
	hasAdminAccount: z.literal(true).optional(),
	adminPassword: adminPasswordSettingSchema.optional(),
	adminPasswordOutcome: adminPasswordOutcomeSchema.optional()
});

type BoxSettings = z.infer<typeof boxSettingsSchema>;

const boxRecordSchema = z.object({
	public_key: boxKeySchema,
	company_id: z.string(),
	encryption_key: boxKeySchema,
	role: boxRoleSchema,
	host_name: z.string().nullable(),
	site: z.string(),
	settings: boxSettingsSchema,
	sealed_company_key: sealedSecretSchema.nullable(),
	last_seen_at: z.string().nullable()
});

type BoxRecord = z.infer<typeof boxRecordSchema>;

export type BoxRow = {
	companyID: string;
	publicKey: string;
	encryptionKey: string;
	role: BoxRole;
	hostName: string | null;
	site: string;
	settings: BoxSettings;
	sealedCompanyKey: SealedSecret | null;
	lastSeenAt: string | null;
};

function boxRowOf(record: BoxRecord): BoxRow {
	return {
		companyID: record.company_id,
		publicKey: record.public_key,
		encryptionKey: record.encryption_key,
		role: record.role,
		hostName: record.host_name,
		site: record.site,
		settings: record.settings,
		sealedCompanyKey: record.sealed_company_key,
		lastSeenAt: record.last_seen_at
	};
}

export async function boxOfPublicKey(client: SupabaseClient, publicKey: string): Promise<BoxRow | null> {
	const { data, error } = await client.from('box').select(boxColumns).eq('public_key', publicKey).maybeSingle();
	if (error) throw new Error(`box ${publicKey}: ${error.message}`);
	if (!data) return null;
	return boxRowOf(boxRecordSchema.parse(data));
}

export async function boxOfCompany(client: SupabaseClient, companyID: string, publicKey: string): Promise<BoxRow | null> {
	const box = await boxOfPublicKey(client, publicKey);
	return box?.companyID === companyID ? box : null;
}

export async function boxesOfCompany(client: SupabaseClient, companyID: string): Promise<BoxRow[]> {
	const { data, error } = await client
		.from('box')
		.select(boxColumns)
		.eq('company_id', companyID)
		.order('claimed_at', { ascending: true });
	if (error) throw new Error(`boxes of ${companyID}: ${error.message}`);
	return data.map((record) => boxRowOf(boxRecordSchema.parse(record)));
}

export async function writeBoxSettings(client: SupabaseClient, box: BoxRow, settings: BoxSettings): Promise<void> {
	const { error } = await client
		.from('box')
		.update({ settings })
		.eq('company_id', box.companyID)
		.eq('public_key', box.publicKey);
	if (error) throw new Error(`box ${box.publicKey} of ${box.companyID}: ${error.message}`);
}

const keyringRecordSchema = z.object({
	sealing_key: boxKeySchema,
	sealed_model_key: heldModelKeySchema.nullable()
});

export type Keyring = { sealingKey: string; sealedModelKey: HeldModelKey | null };

export async function keyringOf(client: SupabaseClient, companyID: string): Promise<Keyring | null> {
	const { data, error } = await client
		.from('box_keyring')
		.select('sealing_key, sealed_model_key')
		.eq('company_id', companyID)
		.maybeSingle();
	if (error) throw new Error(`keyring of ${companyID}: ${error.message}`);
	if (!data) return null;
	const record = keyringRecordSchema.parse(data);
	return { sealingKey: record.sealing_key, sealedModelKey: record.sealed_model_key };
}

export function holdsCompanyKey(box: BoxRow, keyring: Keyring | null): boolean {
	if (!keyring) return false;
	return box.encryptionKey === keyring.sealingKey || box.sealedCompanyKey !== null;
}

export async function companyBoxesOf(client: SupabaseClient, companyID: string): Promise<CompanyBoxes> {
	const [boxes, keyring, readiness] = await Promise.all([
		boxesOfCompany(client, companyID),
		keyringOf(client, companyID),
		boxReadinessOf(client, companyID)
	]);
	const payer = await modelPayerOf(client, companyID, keyring);
	const takeOver = await takeOverOf(client, companyID);
	return {
		boxes: boxes.map((box) => connectedBoxOf(box, keyring, readiness.get(box.publicKey))),
		move: await moveOfCompany(client, companyID, boxes, takeOver),
		sealingKey: keyring?.sealingKey ?? null,
		hasModelKey: Boolean(keyring?.sealedModelKey),
		newestBackupAt: keyring ? await newestKeptBackupAt(client, companyID, keyring.sealingKey) : null,
		takeOver,
		...payer
	};
}

type ModelPayer = Pick<CompanyBoxes, 'creditsCanPayForModels' | 'usesOwnModelKey' | 'paidBy' | 'isPayerChangeWaiting' | 'isModelKeyOnlyOnTheComputer'>;

async function modelPayerOf(client: SupabaseClient, companyID: string, keyring: Keyring | null): Promise<ModelPayer> {
	const [creditsCanPay, report, usesOwnKey] = await Promise.all([
		creditsCanPayForModels(client, companyID),
		modelKeyReportOf(client, companyID),
		usesOwnModelKeyOf(client, companyID)
	]);
	const isHeldByThePlane = Boolean(keyring?.sealedModelKey);
	const running = payerRunning(report, creditsCanPay);
	const intended = payerOfTheModels({ holdsKey: isAModelKeyHeld(isHeldByThePlane, report?.holdsModelKey ?? null), usesOwnKey, creditsCanPay });
	return {
		creditsCanPayForModels: creditsCanPay,
		usesOwnModelKey: usesOwnKey,
		paidBy: running,
		isPayerChangeWaiting: isPayerChangeWaiting(running, intended),
		isModelKeyOnlyOnTheComputer: !isHeldByThePlane && report?.holdsModelKey === true
	};
}

export async function usesOwnModelKeyOf(client: SupabaseClient, companyID: string): Promise<boolean> {
	const { data, error } = await client.from('company').select('uses_own_model_key').eq('id', companyID).single();
	if (error) throw new Error(`whether ${companyID} uses its own model key: ${error.message}`);
	return z.object({ uses_own_model_key: z.boolean() }).parse(data).uses_own_model_key;
}

const keptBackupBucket = 'box_backup';

export async function newestKeptBackupAt(client: SupabaseClient, companyID: string, sealingKey: string): Promise<string | null> {
	const [snapshot, baseBackup] = await Promise.all([
		newestSealedDocumentAt(client, `${companyID}/snapshots`, keptBackupManifestSchema, sealingKey),
		newestSealedDocumentAt(client, `${companyID}/base`, keptBaseBackupSchema, sealingKey)
	]);
	return newerOf(snapshot, baseBackup);
}

function newerOf(first: string | null, second: string | null): string | null {
	if (!first || !second) return first ?? second;
	return Date.parse(first) >= Date.parse(second) ? first : second;
}

async function newestSealedDocumentAt(
	client: SupabaseClient,
	folder: string,
	schema: typeof keptBackupManifestSchema,
	sealingKey: string
): Promise<string | null> {
	const { data, error } = await client.storage
		.from(keptBackupBucket)
		.list(folder, { limit: 1000, sortBy: { column: 'name', order: 'desc' } });
	if (error) throw new Error(`kept backups under ${folder}: ${error.message}`);
	for (const kept of data) {
		const document = await keptDocumentOf(client, `${folder}/${kept.name}`, schema);
		if (document?.name === kept.name && document.sealingKey === sealingKey) return document.createdAt;
	}
	return null;
}

async function keptDocumentOf(
	client: SupabaseClient,
	path: string,
	schema: typeof keptBackupManifestSchema
): Promise<KeptBackupDocument | null> {
	const { data } = await client.storage.from(keptBackupBucket).download(path);
	if (!data) return null;
	const parsed = schema.safeParse(documentOf(await data.text()));
	return parsed.success ? parsed.data : null;
}

function documentOf(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch (refusal) {
		if (refusal instanceof SyntaxError) return null;
		throw refusal;
	}
}

const servingOutcomeSchema = z.enum(['serving', 'moving', 'not_its_box', 'no_backup']);

export type ServingOutcome = z.infer<typeof servingOutcomeSchema>;

export async function makeBoxServe(client: SupabaseClient, companyID: string, publicKey: string): Promise<ServingOutcome> {
	const { data, error } = await client.rpc('make_box_serve', { serving_company: companyID, box_key: publicKey });
	if (error) throw new Error(`making box ${publicKey} serve ${companyID}: ${error.message}`);
	return servingOutcomeSchema.parse(data);
}

const moveRecordSchema = z.object({
	from_box: boxKeySchema,
	to_box: boxKeySchema,
	asked_at: z.string(),
	stopped_at: z.string().nullable(),
	wal_timeline: z.number().int().positive().nullable(),
	wal_position: walPositionSchema.nullable(),
	file_entry: z.number().int().nonnegative().nullable()
});

type MoveRecord = z.infer<typeof moveRecordSchema>;

async function moveRecordOf(client: SupabaseClient, companyID: string): Promise<MoveRecord | null> {
	const { data, error } = await client
		.from('box_move')
		.select('from_box, to_box, asked_at, stopped_at, wal_timeline, wal_position, file_entry')
		.eq('company_id', companyID)
		.maybeSingle();
	if (error) throw new Error(`move of ${companyID}: ${error.message}`);
	return data ? moveRecordSchema.parse(data) : null;
}

async function moveOfCompany(client: SupabaseClient, companyID: string, boxes: BoxRow[], takeOver: TakeOver): Promise<BoxMove | null> {
	const move = await moveRecordOf(client, companyID);
	if (!move) return null;
	const lastSeenAt = boxes.find((box) => box.publicKey === move.from_box)?.lastSeenAt ?? null;
	const target = boxes.find((box) => box.publicKey === move.to_box) ?? null;
	return {
		fromBox: move.from_box,
		toBox: move.to_box,
		askedAt: move.asked_at,
		isToBoxListening: hasCheckedInSinceAsked(target, move),
		stoppedAt: move.stopped_at,
		fromBoxLapsesAt: lastSeenAt ? new Date(Date.parse(lastSeenAt) + takeOver.lapseSeconds * 1000).toISOString() : null
	};
}

export type MoveForBox = { fromBox: string; toBox: string; askedAt: string; stop: LogPosition | null };

async function moveOfBox(client: SupabaseClient, box: BoxRow): Promise<MoveForBox | null> {
	const move = await moveRecordOf(client, box.companyID);
	if (!move || (move.from_box !== box.publicKey && move.to_box !== box.publicKey)) return null;
	if (move.from_box === box.publicKey && !move.stopped_at && !hasCheckedInSinceAsked(await boxOfPublicKey(client, move.to_box), move)) return null;
	return { fromBox: move.from_box, toBox: move.to_box, askedAt: move.asked_at, stop: stopOf(move) };
}

function hasCheckedInSinceAsked(target: BoxRow | null, move: MoveRecord): boolean {
	if (!target?.lastSeenAt) return false;
	return Date.parse(target.lastSeenAt) >= Date.parse(move.asked_at);
}

function stopOf(move: MoveRecord): LogPosition | null {
	if (move.wal_timeline === null || move.wal_position === null) return null;
	return { walTimeline: move.wal_timeline, walPosition: move.wal_position, fileEntry: move.file_entry };
}

export async function noteBoxMove(client: SupabaseClient, publicKey: string, position: LogPosition): Promise<BoxMoveOutcome> {
	const { data, error } = await client.rpc('note_box_move', {
		box_key: publicKey,
		stopped_timeline: position.walTimeline,
		stopped_position: position.walPosition,
		stopped_entry: position.fileEntry
	});
	if (error) throw new Error(`the move of box ${publicKey}: ${error.message}`);
	return boxMoveOutcomeSchema.parse(data);
}

async function companyKeepsABackup(client: SupabaseClient, companyID: string): Promise<boolean> {
	const { data, error } = await client.rpc('company_keeps_a_backup', { kept_company: companyID });
	if (error) throw new Error(`kept backups of ${companyID}: ${error.message}`);
	return data === true;
}

const boxReadinessSchema = z.array(z.object({ public_key: z.string(), is_ready: z.boolean(), share: z.number().nullable() }));

type BoxReadiness = { isReady: boolean; share: number | null };

async function boxReadinessOf(client: SupabaseClient, companyID: string): Promise<Map<string, BoxReadiness>> {
	const { data, error } = await client.rpc('box_readiness_of', { ready_company: companyID });
	if (error) throw new Error(`readiness of the boxes of ${companyID}: ${error.message}`);
	return new Map(boxReadinessSchema.parse(data).map((row) => [row.public_key, { isReady: row.is_ready, share: row.share }]));
}

function connectedBoxOf(box: BoxRow, keyring: Keyring | null, readiness: BoxReadiness | undefined): ConnectedBox {
	return {
		companyID: box.companyID,
		publicKey: box.publicKey,
		encryptionKey: box.encryptionKey,
		role: box.role,
		hostName: box.hostName,
		site: box.site,
		lastSeenAt: box.lastSeenAt,
		holdsCompanyKey: holdsCompanyKey(box, keyring),
		hasAdminAccount: box.settings.hasAdminAccount ?? false,
		isReady: readiness?.isReady ?? false,
		share: readiness?.share ?? null
	};
}

const sharePlacementSchema = z.array(z.object({ public_key: z.string(), kept_through: z.string().nullable() }));

export async function reportBoxShare(client: SupabaseClient, box: BoxRow, report: BoxShareReport | null): Promise<SharePlacement> {
	if (report) await noteBoxShare(client, box, report);
	const [digest, placed] = await Promise.all([
		client.rpc('standbys_digest_of', { standing_company: box.companyID }),
		client.rpc('share_placement_of', { placed_company: box.companyID })
	]);
	if (digest.error) throw new Error(`standbys of ${box.companyID}: ${digest.error.message}`);
	if (placed.error) throw new Error(`where the log of ${box.companyID} is placed: ${placed.error.message}`);
	return {
		standbysDigest: z.string().parse(digest.data),
		standbys: sharePlacementSchema.parse(placed.data).map((standby) => ({ publicKey: standby.public_key, keptThrough: standby.kept_through }))
	};
}

async function noteBoxShare(client: SupabaseClient, box: BoxRow, report: BoxShareReport): Promise<void> {
	const { error } = await client.rpc('note_box_share', {
		box_key: box.publicKey,
		reported_digest: report.rankedAgainst,
		reported_kept_through: report.keptThrough,
		reported_share_pieces: report.sharePieces,
		reported_held_pieces: report.heldPieces,
		reported_log_pieces: report.logPieces
	});
	if (error?.code === checkViolation) throw new BoxRefused(`the record refused this share: ${error.message}`, 400);
	if (error) throw new Error(`share of box ${box.publicKey}: ${error.message}`);
}

export async function keepSealedModelKey(
	client: SupabaseClient,
	companyID: string,
	sealedModelKey: SealedSecret
): Promise<void> {
	const keyring = await keyringOf(client, companyID);
	if (!keyring) throw new BoxRefused('connect the company computer before giving it a model key');
	if (sealedModelKey.recipient !== keyring.sealingKey) {
		throw new BoxRefused('the model key is sealed to a key the company no longer seals to; reload and give it again');
	}
	const { error } = await client
		.from('box_keyring')
		.update({ sealed_model_key: sealedModelKey })
		.eq('company_id', companyID)
		.eq('sealing_key', keyring.sealingKey);
	if (error) throw new Error(`model key of ${companyID}: ${error.message}`);
}

export async function forgetSealedModelKey(client: SupabaseClient, companyID: string): Promise<void> {
	const { error } = await client.from('box_keyring').update({ sealed_model_key: null }).eq('company_id', companyID);
	if (error) throw new Error(`forgetting the model key of ${companyID}: ${error.message}`);
}

export async function keepSealedCompanyKeys(client: SupabaseClient, holder: BoxRow, sealedKeys: SealedSecret[]): Promise<void> {
	const keyring = await keyringOf(client, holder.companyID);
	if (!holdsCompanyKey(holder, keyring)) {
		throw new BoxRefused('only a box that holds the company key may hand it on');
	}
	const [boxes, seals] = await Promise.all([
		boxesAwaitingCompanyKey(client, holder.companyID, keyring),
		sealsAwaitingCompanyKey(client, holder.companyID)
	]);
	for (const sealed of sealedKeys) {
		const box = boxes.find((awaiting) => awaiting.encryptionKey === sealed.recipient);
		if (box) {
			await keepCompanyKeySealedToBox(client, box, sealed);
		} else if (seals.includes(sealed.recipient)) {
			await keepCompanyKeySeal(client, holder.companyID, sealed);
		} else {
			throw new BoxRefused(`nothing of this company waits for its key sealed to ${sealed.recipient}`, 404);
		}
	}
}

export async function handCompanyKeyToBox(client: SupabaseClient, companyID: string, publicKey: string, sealed: SealedSecret): Promise<void> {
	const box = await boxOfCompany(client, companyID, publicKey);
	if (!box) throw new BoxRefused('this company has no such box connected', 404);
	if (holdsCompanyKey(box, await keyringOf(client, companyID))) throw new BoxRefused('this box already holds the company key');
	if (sealed.recipient !== box.encryptionKey) throw new BoxRefused('the company key is sealed to another key than this box\'s', 400);
	await keepCompanyKeySealedToBox(client, box, sealed);
}

async function keepCompanyKeySealedToBox(client: SupabaseClient, box: BoxRow, sealed: SealedSecret): Promise<void> {
	const { error } = await client
		.from('box')
		.update({ sealed_company_key: sealed })
		.eq('company_id', box.companyID)
		.eq('public_key', box.publicKey)
		.is('sealed_company_key', null);
	if (error) throw new Error(`company key for ${box.publicKey}: ${error.message}`);
}

async function keepCompanyKeySeal(client: SupabaseClient, companyID: string, sealed: SealedSecret): Promise<void> {
	const { error } = await client
		.from('company_key_seal')
		.update({ sealed, sealed_at: new Date().toISOString() })
		.eq('company_id', companyID)
		.eq('recipient', sealed.recipient)
		.is('sealed', null);
	if (error) throw new Error(`company key seal for ${sealed.recipient}: ${error.message}`);
}

async function boxesAwaitingCompanyKey(client: SupabaseClient, companyID: string, keyring: Keyring | null): Promise<BoxRow[]> {
	if (!keyring) return [];
	return (await boxesOfCompany(client, companyID)).filter((box) => !holdsCompanyKey(box, keyring));
}

async function sealsAwaitingCompanyKey(client: SupabaseClient, companyID: string): Promise<string[]> {
	const { data, error } = await client.from('company_key_seal').select('recipient').eq('company_id', companyID).is('sealed', null);
	if (error) throw new Error(`company key seals of ${companyID}: ${error.message}`);
	return data.map((seal) => boxKeySchema.parse(seal.recipient));
}

async function awaitingCompanyKeyOf(client: SupabaseClient, companyID: string, boxes: BoxRow[]): Promise<string[]> {
	return [...boxes.map((box) => box.encryptionKey), ...(await sealsAwaitingCompanyKey(client, companyID))];
}

async function awaitsAnAdministrator(client: SupabaseClient, companyID: string, keyring: Keyring): Promise<boolean> {
	const [boxes, sealed] = await Promise.all([
		boxesOfCompany(client, companyID),
		client.from('company_key_seal').select('recipient', { count: 'exact', head: true }).eq('company_id', companyID).not('sealed', 'is', null)
	]);
	if (sealed.error) throw new Error(`company key seals of ${companyID}: ${sealed.error.message}`);
	return !boxes.some((box) => holdsCompanyKey(box, keyring)) && (sealed.count ?? 0) > 0;
}

export type BoxSession = {
	configuration: BoxConfiguration;
	session: HostSession;
	role: BoxRole;
	sealingKey: string;
	sealedCompanyKey: SealedSecret | null;
	sealedModelKey: HeldModelKey | null;
	awaitingCompanyKey: string[];
	boxesAwaitingCompanyKey: BoxAwaitingByBothKeys[];
	awaitsAnAdministrator: boolean;
	keepsBackups: boolean;
	takeOver: TakeOver;
	move: MoveForBox | null;
	serviceLapsesInSeconds: number | null;
	targetVersion: string | null;
	restartsToFollowTheModelPayer: boolean;
};

export async function boxSessionFor(
	credentials: SigningCredentials,
	publicKey: string,
	environment: Environment,
	appURL: string,
	packageVersion: string | null = null
): Promise<BoxSession | null> {
	const client = controlPlane(credentials);
	const box = await boxOfPublicKey(client, publicKey);
	if (!box) return null;
	const keyring = await keyringOf(client, box.companyID);
	if (!keyring) throw new Error(`company ${box.companyID} has a box and no keyring`);

	const move = await moveOfBox(client, box);
	const role = await noteBoxSeen(client, box, packageVersion);
	const holdsKey = holdsCompanyKey(box, keyring);
	const awaitingBoxes = holdsKey ? await boxesAwaitingCompanyKey(client, box.companyID, keyring) : [];
	return {
		configuration: await boxConfigurationOf(client, box.companyID, environment, appURL),
		session: await hostSessionOfCompany(credentials, box.companyID, { fleetID: publicKey }),
		role,
		sealingKey: keyring.sealingKey,
		sealedCompanyKey: box.sealedCompanyKey,
		sealedModelKey: holdsKey ? keyring.sealedModelKey : null,
		awaitingCompanyKey: holdsKey ? await awaitingCompanyKeyOf(client, box.companyID, awaitingBoxes) : [],
		boxesAwaitingCompanyKey: boxesAwaitingByBothKeys(awaitingBoxes),
		awaitsAnAdministrator: !holdsKey && (await awaitsAnAdministrator(client, box.companyID, keyring)),
		keepsBackups: await companyKeepsABackup(client, box.companyID),
		takeOver: await takeOverOf(client, box.companyID),
		move,
		serviceLapsesInSeconds: role === 'standby' ? await secondsUntilTheServiceBoxLapses(client, box.companyID) : null,
		targetVersion: role === 'standby' ? targetAStandbyTakes(await targetVersionOf(client, box.companyID), packageVersion) : null,
		restartsToFollowTheModelPayer: role === 'service' && (await payerChangeWaitsOn(client, box))
	};
}

const boxModelKeyReportSchema = z.object({ holds_model_key: z.boolean().nullable(), uses_own_model_key_at_start: z.boolean().nullable() });

async function payerChangeWaitsOn(client: SupabaseClient, box: BoxRow): Promise<boolean> {
	const [reported, creditsCanPay, usesOwnKey] = await Promise.all([
		client.from('box').select('holds_model_key, uses_own_model_key_at_start').eq('public_key', box.publicKey).single(),
		creditsCanPayForModels(client, box.companyID),
		usesOwnModelKeyOf(client, box.companyID)
	]);
	if (reported.error) throw new Error(`what box ${box.publicKey} said about its model key: ${reported.error.message}`);
	const report = boxModelKeyReportSchema.parse(reported.data);
	const running = payerRunning({ holdsModelKey: report.holds_model_key, usesOwnModelKeyAtStart: report.uses_own_model_key_at_start }, creditsCanPay);
	const intended = payerOfTheModels({ holdsKey: report.holds_model_key, usesOwnKey, creditsCanPay });
	return isPayerChangeWaiting(running, intended);
}

async function targetVersionOf(client: SupabaseClient, companyID: string): Promise<string | null> {
	const { data, error } = await client.from('box_release').select('target_version').eq('company_id', companyID).maybeSingle();
	if (error) throw new Error(`release of ${companyID}: ${error.message}`);
	return data ? z.string().parse(data.target_version) : null;
}

export type BoxShortOfRelease = { publicKey: string; hostName: string | null; packageVersion: string | null };

const boxShortOfReleaseSchema = z.object({
	public_key: z.string(),
	host_name: z.string().nullable(),
	package_version: z.string().nullable()
});

export async function aimStandbyBoxesAt(client: SupabaseClient, servingKey: string, targetVersion: string): Promise<BoxShortOfRelease[]> {
	const { data, error } = await client.rpc('aim_standby_boxes_at', { box_key: servingKey, target: targetVersion });
	if (error?.code === insufficientPrivilege) throw new BoxRefused('only the box that serves the company aims its standby boxes at a release', 409);
	if (error?.code === checkViolation) throw new BoxRefused(`the record refused this release: ${error.message}`, 400);
	if (error) throw new Error(`aiming the standby boxes of ${servingKey} at ${targetVersion}: ${error.message}`);
	return standbyBoxesShortOf(
		targetVersion,
		z.array(boxShortOfReleaseSchema).parse(data).map((short) => ({
			publicKey: short.public_key,
			hostName: short.host_name,
			packageVersion: short.package_version
		}))
	);
}

async function noteBoxSeen(client: SupabaseClient, box: BoxRow, packageVersion: string | null): Promise<BoxRole> {
	const { data, error } = await client.rpc('note_box_seen', { box_key: box.publicKey, seen_version: packageVersion });
	if (error) throw new Error(`box ${box.publicKey}: ${error.message}`);
	return boxRoleSchema.parse(data);
}

const takeOverRecordSchema = z.object({ is_automatic: z.boolean(), lapse_seconds: z.number().int() });

export async function takeOverOf(client: SupabaseClient, companyID: string): Promise<TakeOver> {
	const { data, error } = await client.rpc('take_over_of', { taken_company: companyID }).single();
	if (error) throw new Error(`take-over of ${companyID}: ${error.message}`);
	const record = takeOverRecordSchema.parse(data);
	return { isAutomatic: record.is_automatic, lapseSeconds: record.lapse_seconds };
}

async function secondsUntilTheServiceBoxLapses(client: SupabaseClient, companyID: string): Promise<number | null> {
	const { data, error } = await client.rpc('seconds_until_the_service_box_lapses', { lapsing_company: companyID });
	if (error) throw new Error(`when the service box of ${companyID} lapses: ${error.message}`);
	return z.number().int().nullable().parse(data);
}

const checkViolation = '23514';

const insufficientPrivilege = '42501';

export async function keepTakeOver(client: SupabaseClient, companyID: string, takeOver: TakeOver): Promise<void> {
	const { error } = await client
		.from('box_take_over')
		.upsert({ company_id: companyID, is_automatic: takeOver.isAutomatic, lapse_seconds: takeOver.lapseSeconds });
	if (error?.code === checkViolation) throw new BoxRefused(`the record refused this lapse: ${error.message}`, 400);
	if (error) throw new Error(`take-over of ${companyID}: ${error.message}`);
}

export async function placeBox(client: SupabaseClient, companyID: string, publicKey: string, placement: BoxPlacement): Promise<boolean> {
	const { data, error } = await client
		.from('box')
		.update({ site: placement.site })
		.eq('company_id', companyID)
		.eq('public_key', publicKey)
		.select('public_key');
	if (error?.code === checkViolation) throw new BoxRefused(`the record refused this placement: ${error.message}`, 400);
	if (error) throw new Error(`placing box ${publicKey} of ${companyID}: ${error.message}`);
	return data.length === 1;
}

async function boxConfigurationOf(
	client: SupabaseClient,
	companyID: string,
	environment: Environment,
	appURL: string
): Promise<BoxConfiguration> {
	const { data, error } = await client
		.from('company')
		.select('id, name, slug')
		.eq('id', companyID)
		.single<{ id: string; name: string; slug: string }>();
	if (error) throw new Error(`company ${companyID}: ${error.message}`);
	const configuration = boxConfigurationSchema.safeParse({
		schemaVersion: 1,
		appURL,
		company: data,
		centralPlane: { projectURL: environment.SUPABASE_URL, publishableKey: environment.SUPABASE_PUBLISHABLE_KEY },
		gatewayURL: environment.GATEWAY_URL
	});
	if (!configuration.success) throw new Error('the company computer connection is not configured');
	return configuration.data;
}
