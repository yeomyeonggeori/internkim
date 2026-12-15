import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { withoutPictureMetadata } from '../../../../.dependency/blueclaw/chatd/src/picture/metadata.ts';

const agentPicture = new URL('../../../../assets/internkim.square.png', import.meta.url);

test('the picture the agent starts with is shipped as the messenger takes it', () => {
	expect(withoutPictureMetadata(new Uint8Array(readFileSync(agentPicture))).removed).toEqual([]);
});
