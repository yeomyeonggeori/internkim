import { expect, test } from 'bun:test';
import { boxAssertionOf } from '../../../../workers/cloud-kim/src/box-assertion';
import { freshBoxIdentity } from '../../../../workers/cloud-kim/src/box-identity';
import { boxKeyOfAssertion } from '../../../src/lib/server/box';

test('the central plane takes the cloud-kim worker for the box whose keys it keeps', async () => {
	const identity = await freshBoxIdentity();
	expect(await boxKeyOfAssertion(await boxAssertionOf(identity, Date.now()))).toBe(identity.publicKeys.publicKey);
});
