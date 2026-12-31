import { expect, test } from 'bun:test';
import { apiPictureCapability, type Dispatch } from '../../../../host/relay/forward';
import { serveRoutedCall } from '../../../../host/relay/gateway-connector';
import { messengerPictureCapability, refusalOfARelayWithout } from '$lib/server/public-api/record/person-picture-tools';

test('a relay refuses a capability it does not have in the words the app reads', async () => {
	const capability = 'person.api.newer';

	const answered = await serveRoutedCall({ kind: 'call', requestID: 'r1', capability, body: {}, memberID: null }, {} as Dispatch);

	expect(answered).toMatchObject({ status: 400, body: { error: refusalOfARelayWithout(capability) } });
});

test('the app asks the relay to set a picture by the name it answers to', () => {
	expect(messengerPictureCapability).toBe(apiPictureCapability);
});
