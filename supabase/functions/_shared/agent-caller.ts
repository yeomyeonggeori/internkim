import { theHolderNamedBy } from './host-holder.ts';
import { refuse } from './http.ts';
import { callerClient, serviceClient, type SupabaseClient } from './service-client.ts';

export type CallingComputer = { boxKey: string };

export type CallingAgent = {
	client: SupabaseClient;
	companyID: string;
	computer: CallingComputer;
};

export async function callingAgent(request: Request): Promise<CallingAgent> {
	const authorization = request.headers.get('authorization') ?? '';
	const presented = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
	if (!presented) refuse(401, 'no company computer credential');

	const answer = await callerClient(request).rpc('my_box_holds_the_company');
	const { companyID, boxKey } = theHolderNamedBy(answer, presented);
	return { client: serviceClient(), companyID, computer: { boxKey } };
}
