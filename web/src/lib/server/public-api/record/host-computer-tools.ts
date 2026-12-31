import { boxFingerprintOf, type ConnectedBox } from '$lib/company/box';
import { BoxRefused, companyBoxesOf, placeBox, releaseBox } from '$lib/server/box';
import { hostConnectionOf } from '$lib/server/company-host-setup';
import type {
	HostComputer,
	HostComputerDeleteInput,
	HostComputerDeleteResult,
	HostComputerListResult,
	HostComputerUpdateInput
} from '../catalog/host-computer';
import { InputRefused, RecordRuleBroken } from '../refusal';
import { refuseUnlessAWorkingAdministratorAsks } from './administrator';
import type { RecordContext } from './company';
import { titleNearness, typoNearness } from './hint-nearness';
import { HintRefused, normalized, resolveHint, titleReachOf, type HintMatcher } from './hint-resolution';

const reachOfName = titleReachOf((box: ConnectedBox) => box.hostName ?? '');
const reachOfSite = titleReachOf((box: ConnectedBox) => box.site);

const computerMatcher: HintMatcher<ConnectedBox> = {
	identifiersOf: (box) => [box.publicKey, boxFingerprintOf(box.publicKey)],
	reachOf: (box, asked) => closestOf(reachOfName(box, asked), reachOfSite(box, asked)),
	nearnessTo: (box, hint) =>
		Math.max(typoNearness(normalized(hint), normalized(box.hostName ?? '')), titleNearness(normalized(hint), normalized(box.site)))
};

function closestOf(...reaches: number[]): number {
	const reached = reaches.filter((reach) => reach > 0);
	return reached.length > 0 ? Math.min(...reached) : 0;
}

export async function hostComputerList(context: RecordContext): Promise<HostComputerListResult> {
	await refuseUnlessAWorkingAdministratorAsks(context, 'reads the company computers');
	const [{ boxes, newestBackupAt, paidBy }, connection] = await Promise.all([
		companyBoxesOf(context.accountDirectory, context.companyID),
		hostConnectionOf(context.accountDirectory, context.companyID)
	]);
	return {
		computers: boxes.map(answeredComputer),
		newestBackupAt,
		modelsPaidBy: paidBy,
		connectionFile: { isIssued: connection.hasConfiguration, lastSeenAt: connection.lastSeenAt }
	};
}

export async function hostComputerUpdate(context: RecordContext, input: HostComputerUpdateInput): Promise<HostComputer> {
	await refuseUnlessAWorkingAdministratorAsks(context, 'changes a company computer');
	const box = computerOfHint(await boxesOf(context), input.computerHint);
	const isPlaced = await placedOrRefused(context, box, input.site);
	if (!isPlaced) throw computerGone(input.computerHint);
	return answeredComputer({ ...box, site: input.site });
}

export async function hostComputerDelete(context: RecordContext, input: HostComputerDeleteInput): Promise<HostComputerDeleteResult> {
	await refuseUnlessAWorkingAdministratorAsks(context, 'disconnects a company computer');
	const boxes = await boxesOf(context);
	const box = computerOfHint(boxes, input.computerHint);
	if (box.isCloudKim) {
		throw new RecordRuleBroken('the computer hosted in the cloud is removed in the settings of the app, which stops it too');
	}
	if (input.stopsTheAgent !== true && !boxes.some((other) => other !== box && other.holdsCompanyKey)) {
		throw new InputRefused(
			'no other computer can carry the company, so its agent and messenger stop without this one; set stopsTheAgent once the requester agreed to that',
			'host_computer_carries_the_company'
		);
	}
	if (!(await releaseBox(context.accountDirectory, context.companyID, box.publicKey))) throw computerGone(input.computerHint);
	return { computerID: box.publicKey, name: box.hostName, remainingCount: boxes.length - 1 };
}

async function boxesOf(context: RecordContext): Promise<ConnectedBox[]> {
	return (await companyBoxesOf(context.accountDirectory, context.companyID)).boxes;
}

async function placedOrRefused(context: RecordContext, box: ConnectedBox, site: string): Promise<boolean> {
	try {
		return await placeBox(context.accountDirectory, context.companyID, box.publicKey, { site });
	} catch (refusal) {
		if (refusal instanceof BoxRefused) throw new InputRefused(refusal.message);
		throw refusal;
	}
}

function computerOfHint(boxes: ConnectedBox[], hint: string): ConnectedBox {
	const resolution = resolveHint(hint, boxes, computerMatcher);
	if (resolution.outcome === 'resolved') return resolution.match;
	throw new HintRefused('computer', hint, resolution.outcome, resolution.candidates.map(candidateOf));
}

function computerGone(hint: string): HintRefused {
	return new HintRefused('computer', hint, 'not_found', []);
}

function candidateOf(box: ConnectedBox): { id: string; label: string } {
	const label = [box.hostName, box.site, boxFingerprintOf(box.publicKey)].filter((part) => part).join(', ');
	return { id: box.publicKey, label };
}

function answeredComputer(box: ConnectedBox): HostComputer {
	return {
		computerID: box.publicKey,
		name: box.hostName,
		shortID: boxFingerprintOf(box.publicKey),
		site: box.site,
		state: stateOf(box),
		lastSeenAt: box.lastSeenAt,
		companyDataShare: box.share,
		isCloudKim: box.isCloudKim
	};
}

function stateOf(box: ConnectedBox): HostComputer['state'] {
	if (!box.holdsCompanyKey) return 'waiting_for_company_key';
	return box.isReady ? 'ready' : 'getting_ready';
}
