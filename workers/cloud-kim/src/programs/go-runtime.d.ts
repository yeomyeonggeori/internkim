export type GoRuntime = {
	argv: string[];
	env: Record<string, string>;
	importObject: WebAssembly.Imports;
	run: (instance: WebAssembly.Instance) => Promise<void>;
};

export function goRuntimeFor(scope: object): new () => GoRuntime;
