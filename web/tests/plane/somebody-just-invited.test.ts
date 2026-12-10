import { afterAll, beforeAll, expect, test } from 'bun:test';
import { addMember, claimMemberFor } from '../../src/lib/server/control-plane';
import { aCompanyPlane, type ACompanyPlane, hostServiceHeaders } from './a-company-plane';

// Somebody is invited and asks the agent something in the same minute. The
// roster is what decides who may act at all. The door answers at once and asks
// the loop that keeps the directory applied for a pass right away, so "just
// invited" and "can be written to" are one pass apart, not the two minutes
// between passes.

let plane: ACompanyPlane;

beforeAll(async () => {
	plane = await aCompanyPlane({ messengerPlatform: 'buzz' });
}, 120_000);

afterAll(async () => {
	await plane?.stop();
});

async function peopleTheDeviceKnows(): Promise<string[]> {
	const answer = await fetch(`${plane.blueclawURL}/admin/api/policy`, { headers: hostServiceHeaders(plane.serviceToken) });
	const policy = (await answer.json()) as { people?: { emails?: string[] }[] };
	return (policy.people ?? []).flatMap((person) => person.emails ?? []);
}

test('somebody invited after the plane is up reaches it when the company says so', async () => {
	const newcomerEmail = `newcomer-${crypto.randomUUID().slice(0, 8)}@example.test`;
	expect(await peopleTheDeviceKnows()).not.toContain(newcomerEmail);

	const memberID = await addMember(plane.admin, plane.companyID, newcomerEmail);
	expect(memberID).toBeTruthy();
	const account = await plane.admin.auth.admin.createUser({
		email: newcomerEmail,
		password: 'seed-password',
		email_confirm: true
	});
	if (account.error) throw new Error(account.error.message);
	await claimMemberFor(plane.admin, account.data.user.id, newcomerEmail);

	const told = await fetch(`${plane.admindURL}/admin/api/directory/changed`, { method: 'POST', headers: hostServiceHeaders(plane.serviceToken) });
	expect(told.status).toBe(202);

	const passStartedByTheNotice = Date.now() + 30_000;
	let known = await peopleTheDeviceKnows();
	while (!known.includes(newcomerEmail) && Date.now() < passStartedByTheNotice) {
		await Bun.sleep(250);
		known = await peopleTheDeviceKnows();
	}
	expect(
		known,
		'the company said its directory changed and the device did not read the roster again, ' +
			'so somebody just invited cannot be resolved until the two-minute pass comes round'
	).toContain(newcomerEmail);
}, 60_000);
