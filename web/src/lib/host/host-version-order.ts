const semanticEpoch = 1;
const dateEpoch = 0;
const datePattern = /^(\d{4})\.(\d{2})\.(\d{2})\.(\d{6})$/;
const semanticPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:\+([1-9]\d{0,8}))?$/;

type HostVersion =
	| { kind: 'date'; date: string }
	| { kind: 'semantic'; major: number; minor: number; patch: number; commits: number };

export function isOlderRelease(version: string, than: string): boolean {
	const left = parseHostVersion(version);
	const right = parseHostVersion(than);
	if (left === null && right === null) return version < than;
	if (left === null) return true;
	if (right === null) return false;
	return compareHostVersions(left, right) < 0;
}

function parseHostVersion(text: string): HostVersion | null {
	const trimmed = withoutLeadingV(text.trim());
	const separator = trimmed.indexOf(':');
	const release = separator === -1 ? trimmed : trimmed.slice(separator + 1);
	const version = parseRelease(release);
	if (version === null) return null;
	if (separator !== -1 && trimmed.slice(0, separator) !== String(epochOf(version))) return null;
	return version;
}

function withoutLeadingV(text: string): string {
	return text.startsWith('v') ? text.slice(1) : text;
}

function parseRelease(release: string): HostVersion | null {
	const date = datePattern.exec(release);
	if (date) return { kind: 'date', date: date.slice(1).join('.') };
	const semantic = semanticPattern.exec(release);
	if (!semantic) return null;
	return {
		kind: 'semantic',
		major: Number(semantic[1]),
		minor: Number(semantic[2]),
		patch: Number(semantic[3]),
		commits: semantic[4] === undefined ? 0 : Number(semantic[4])
	};
}

function epochOf(version: HostVersion): number {
	return version.kind === 'semantic' ? semanticEpoch : dateEpoch;
}

function compareHostVersions(left: HostVersion, right: HostVersion): number {
	if (left.kind === 'date' && right.kind === 'date') return compareText(left.date, right.date);
	if (left.kind === 'date') return -1;
	if (right.kind === 'date') return 1;
	const pairs: [number, number][] = [
		[left.major, right.major],
		[left.minor, right.minor],
		[left.patch, right.patch],
		[left.commits, right.commits]
	];
	for (const [leftPart, rightPart] of pairs) {
		if (leftPart !== rightPart) return leftPart < rightPart ? -1 : 1;
	}
	return 0;
}

function compareText(left: string, right: string): number {
	if (left === right) return 0;
	return left < right ? -1 : 1;
}
