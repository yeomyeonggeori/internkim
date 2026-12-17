import * as onnxRuntime from 'onnxruntime-web/wasm';

export { onnxRuntime };

export function onnxRuntimeAssetPath(): string {
	return `https://cdn.jsdelivr.net/npm/onnxruntime-web@${onnxRuntime.env.versions.web}/dist/`;
}
