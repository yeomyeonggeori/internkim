import type { Volume } from 'memfs';
import { goRuntimeFor } from '../programs/go-runtime.js';
import { programScopeOf, type Reach } from './program-scope';

export type CompanyProgram = {
	module: WebAssembly.Module;
	commandLine: [string, ...string[]];
	environment: Record<string, string>;
	files: Volume;
	host: object;
	reach: Reach;
	onOutput: (text: string) => void;
};

export type RunningProgram = { ended: Promise<void>; memoryBytes: () => number };

export async function runProgram({ module, commandLine, environment, files, host, reach, onOutput }: CompanyProgram): Promise<RunningProgram> {
	const Runtime = goRuntimeFor(programScopeOf(files, reach, host, onOutput));
	const runtime = new Runtime();
	runtime.argv = commandLine;
	runtime.env = environment;
	const instance = await WebAssembly.instantiate(module, runtime.importObject);
	const memory = instance.exports.mem;
	if (!(memory instanceof WebAssembly.Memory)) throw new Error('a Go program exports its memory as mem');
	return { ended: runtime.run(instance), memoryBytes: () => memory.buffer.byteLength };
}
