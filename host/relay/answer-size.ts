import { largestMessageTheGatewayReceives } from '../../workers/connection-gateway/src/host-protocol';
import type { GatewayAnswer } from './gateway-connector';

const answerOverheadBytes = 512;

export const largestPictureBytes = Math.floor(((largestMessageTheGatewayReceives - answerOverheadBytes) * 3) / 4);

export function answerByteLength(answer: GatewayAnswer): number {
	return Buffer.byteLength(JSON.stringify(answer));
}

export function oversizeNotice(answer: GatewayAnswer): GatewayAnswer | null {
	const bytes = answerByteLength(answer);
	if (bytes <= largestMessageTheGatewayReceives) return null;
	return {
		...answer,
		status: 413,
		body: { error: `the answer is ${bytes} bytes, over the ${largestMessageTheGatewayReceives} the connection gateway receives in one message` }
	};
}
