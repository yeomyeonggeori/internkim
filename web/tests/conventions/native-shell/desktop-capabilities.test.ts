import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { desktopAnswersProbesParameter, desktopRunsParameter } from '$lib/native-shell/desktop-control';

const repositoryRoot = new URL('../../../../', import.meta.url);
const desktopControl = new URL('.dependency/internkim-app/src-tauri/plugins/desktop-control/src/', repositoryRoot);

function sourceOf(path: URL): string {
	return readFileSync(path, 'utf8');
}

function rustStringConstants(source: string): Map<string, string> {
	return new Map([...source.matchAll(/^pub const (\w+): &str = "([^"]*)";$/gm)].map(([, name, value]) => [name, value]));
}

function typeScriptStringConstant(source: string, name: string): string {
	return source.match(new RegExp(`^export const ${name} = '([^']*)';$`, 'm'))?.[1] ?? '';
}

function goStringConstant(source: string, name: string): string {
	return source.match(new RegExp(`^const ${name} = "([^"]*)"$`, 'm'))?.[1] ?? '';
}

function goJSONName(source: string, structure: string, field: string): string {
	const body = source.match(new RegExp(`^type ${structure} struct \\{\\n([\\s\\S]*?)^\\}`, 'm'))?.[1] ?? '';
	return body.match(new RegExp(`^\\s*${field}\\s+\\S+\\s+\`json:"([^",]*)`, 'm'))?.[1] ?? '';
}

describe('what the desktop app announces it runs', () => {
	const announced = rustStringConstants(sourceOf(new URL('capabilities.rs', desktopControl)));
	const capabilityd = sourceOf(new URL('internal/capabilityd/requester_browser_stations.go', repositoryRoot));
	const desktopRun = sourceOf(new URL('internal/capabilityd/desktop_run_tool.go', repositoryRoot));
	const gateway = sourceOf(new URL('workers/connection-gateway/src/company-connection.ts', repositoryRoot));

	test('is the desktop program the gateway assumes, and the two stations and shell capabilityd asks for, by the same names', () => {
		const expected = [
			typeScriptStringConstant(gateway, 'desktopProgramCapability'),
			goStringConstant(capabilityd, 'browserStationCapability'),
			goStringConstant(capabilityd, 'desktopStationCapability'),
			goStringConstant(desktopRun, 'shellCapability')
		];
		expect(expected).not.toContain('');
		expect([...announced.values()]).toEqual(expected);
	});

	test('is sent under the parameter the gateway reads', () => {
		expect(desktopRunsParameter).toBe(typeScriptStringConstant(gateway, 'desktopRunsParameter'));
		expect(desktopAnswersProbesParameter).toBe(typeScriptStringConstant(gateway, 'desktopAnswersProbesParameter'));
	});
});

describe('how long the desktop app waits for its browser station to stop', () => {
	test('is the bound the station promises to stop within once its input ends', () => {
		const appWaits = sourceOf(new URL('station.rs', desktopControl)).match(/^const STOP_LIMIT: Duration = Duration::from_secs\((\d+)\);$/m)?.[1] ?? '';
		const stationStops = sourceOf(new URL('internal/browserstation/serve.go', repositoryRoot)).match(/^\s*LongestStop\s*=\s*(\d+) \* time\.Second$/m)?.[1] ?? '';
		expect(stationStops).not.toBe('');
		expect(appWaits).toBe(stationStops);
	});
});

describe('the browser station answer the desktop app reads and writes', () => {
	const station = rustStringConstants(sourceOf(new URL('station.rs', desktopControl)));
	const answer = sourceOf(new URL('internal/browserstation/request.go', repositoryRoot));

	test('names its request and its error as the station program does', () => {
		const answerFields = [goJSONName(answer, 'Answer', 'RequestID'), goJSONName(answer, 'Answer', 'Error')];
		expect(answerFields).not.toContain('');
		expect([station.get('REQUEST_ID_FIELD'), station.get('ERROR_FIELD')]).toEqual(answerFields);
	});
});

describe('the shell work the desktop app reads and the answer it writes', () => {
	const shell = rustStringConstants(sourceOf(new URL('shell.rs', desktopControl)));
	const station = rustStringConstants(sourceOf(new URL('station.rs', desktopControl)));
	const desktopRun = sourceOf(new URL('internal/capabilityd/desktop_run_tool.go', repositoryRoot));

	test('names the command, the exit code and both streams as capabilityd does', () => {
		const capabilitydFields = [
			goJSONName(desktopRun, 'shellWork', 'RequestID'),
			goJSONName(desktopRun, 'shellWork', 'Command'),
			goJSONName(desktopRun, 'shellAnswer', 'ExitCode'),
			goJSONName(desktopRun, 'shellAnswer', 'Stdout'),
			goJSONName(desktopRun, 'shellAnswer', 'Stderr'),
			goJSONName(desktopRun, 'shellAnswer', 'Error')
		];
		expect(capabilitydFields).not.toContain('');
		expect([
			station.get('REQUEST_ID_FIELD'),
			shell.get('COMMAND_FIELD'),
			shell.get('EXIT_CODE_FIELD'),
			shell.get('STDOUT_FIELD'),
			shell.get('STDERR_FIELD'),
			station.get('ERROR_FIELD')
		]).toEqual(capabilitydFields);
	});
});
