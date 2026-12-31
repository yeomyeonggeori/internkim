import { json, refuse, serveRefusals } from '../_shared/http.ts';
import { callingMember } from '../_shared/member-caller.ts';
import { localeOfMember } from '../_shared/member-locale.ts';
import { pushToMemberDevices } from '../_shared/push-to-member-devices.ts';
import { selfTestNotification } from '../_shared/self-test-notification.ts';
import { pushKeysFromVault, reachesSomeDevice } from '../_shared/push-keys.ts';

Deno.serve(
	serveRefusals(async (request) => {
		if (request.method !== 'POST') refuse(405, 'POST only');
		const { caller, record, memberID } = await callingMember(request);
		const pushKeys = await pushKeysFromVault(record);
		if (!reachesSomeDevice(pushKeys)) refuse(503, 'this deployment holds no push keys, so it cannot send notifications yet');

		const { reached, pruned } = await pushToMemberDevices(
			caller,
			memberID,
			selfTestNotification(await localeOfMember(record, memberID)),
			pushKeys,
			Math.floor(Date.now() / 1000)
		);
		return json({ reached, pruned });
	})
);
