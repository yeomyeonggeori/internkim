import { posix } from 'node:path';
import { createFsFromVolume, type Volume } from 'memfs';

export type Reach = (request: Request) => Promise<Response>;

type NodeCallback = (error: Error | null, written?: number) => void;

const standardOutput = 1;
const standardError = 2;

const sharedWithEveryProgram = {
	AbortController,
	Array,
	Date,
	Error,
	Headers,
	Object,
	Promise,
	Request,
	Response,
	String,
	Symbol,
	TextDecoder,
	TextEncoder,
	TransformStream,
	Uint8Array,
	crypto,
	performance
};

const rootProcess = {
	pid: 1,
	ppid: 0,
	getuid: () => 0,
	getgid: () => 0,
	geteuid: () => 0,
	getegid: () => 0,
	getgroups: () => [],
	umask: () => 0o022,
	cwd: () => '/',
	chdir: () => undefined
};

export function programScopeOf(files: Volume, reach: Reach, host: object, onOutput: (text: string) => void): object {
	return {
		...sharedWithEveryProgram,
		setTimeout: (work: () => void, milliseconds: number) => setTimeout(work, milliseconds),
		fs: filesThatPrint(files, onOutput),
		path: posix,
		process: rootProcess,
		fetch: (address: string, { credentials: _credentials, mode: _mode, ...options }: RequestInit & { credentials?: string; mode?: string } = {}) =>
			reach(new Request(address, options)),
		blueclawWorker: host
	};
}

function filesThatPrint(files: Volume, onOutput: (text: string) => void): object {
	const kept = createFsFromVolume(files);
	const decoder = new TextDecoder();
	const prints = (descriptor: number) => descriptor === standardOutput || descriptor === standardError;
	return Object.assign(Object.create(kept), {
		writeSync(descriptor: number, bytes: Uint8Array): number {
			onOutput(decoder.decode(bytes));
			return bytes.length;
		},
		write(descriptor: number, bytes: Uint8Array, offset: number, length: number, position: number | null, done: NodeCallback): void {
			if (!prints(descriptor)) {
				if (position === null) kept.write(descriptor, bytes, offset, length, done);
				else kept.write(descriptor, bytes, offset, length, position, done);
				return;
			}
			onOutput(decoder.decode(bytes.subarray(offset, offset + length)));
			done(null, length);
		}
	});
}
