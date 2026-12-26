import { boxAssertionOf } from './box-assertion';
import type { BoxIdentity } from './box-identity';

export async function isBoxClaimed(appURL: string, identity: BoxIdentity): Promise<boolean> {
	const response = await fetch(`${appURL}/api/box/announce`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${await boxAssertionOf(identity, Date.now())}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ encryptionKey: identity.publicKeys.encryptionKey })
	});
	if (!response.ok) throw new Error(`${appURL} answered ${response.status} to whether a box is claimed`);
	const answer: unknown = await response.json();
	if (typeof answer !== 'object' || answer === null || !('isClaimed' in answer) || typeof answer.isClaimed !== 'boolean') {
		throw new Error(`${appURL} did not say whether a box is claimed`);
	}
	return answer.isClaimed;
}
