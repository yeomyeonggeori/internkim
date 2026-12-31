import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import { companyComputerName, hostConfigurationSchema, type HostConfiguration, type HostSetupStatus } from '$lib/company/host-setup';
import { issueAgentKey } from './control-plane';
import { callingMember, type CallingMember } from './member-request';
import type { Environment } from './agent-request';

export async function callingHostAdministrator(
	request: Request,
	environment: Environment,
	resolveCaller: typeof callingMember = callingMember
): Promise<CallingMember> {
	const member = await resolveCaller(request, environment);
	if (member.isConnectedClient) error(403, 'sign in to manage the company computer');
	const administrator = await member.caller.from('member')
		.select('is_admin, is_working').eq('id', member.memberID)
		.single<{ is_admin: boolean; is_working: boolean }>();
	if (administrator.error) error(502, administrator.error.message);
	if (!administrator.data?.is_admin || !administrator.data.is_working) {
		error(403, 'only an active administrator can connect the company computer');
	}
	return member;
}

export async function companyHostSetupStatus(member: CallingMember): Promise<HostSetupStatus> {
	const company = await member.caller.from('company').select('id, name, slug')
		.eq('id', member.companyID).single<HostConfiguration['company']>();
	if (company.error) error(502, company.error.message);
	return { company: company.data, ...(await hostConnectionOf(member.record, member.companyID)) };
}

export type HostConnection = Pick<HostSetupStatus, 'hasConfiguration' | 'lastSeenAt'>;

export async function hostConnectionOf(record: SupabaseClient, companyID: string): Promise<HostConnection> {
	const computer = await record.from('agent').select('last_seen_at')
		.eq('company_id', companyID).eq('name', companyComputerName)
		.maybeSingle<{ last_seen_at: string | null }>();
	if (computer.error) throw new Error(`the connection of company ${companyID}: ${computer.error.message}`);
	return { hasConfiguration: Boolean(computer.data), lastSeenAt: computer.data?.last_seen_at ?? null };
}

export async function createHostConfiguration(
	member: CallingMember,
	environment: Environment,
	appURL: string,
	replaceExisting: boolean
): Promise<HostConfiguration> {
	const status = await companyHostSetupStatus(member);
	if (status.hasConfiguration && !replaceExisting) error(409, 'confirm replacing the existing computer connection');
	const configuration = hostConfigurationSchema.omit({ agentKey: true }).safeParse({
		schemaVersion: 1,
		appURL,
		company: status.company,
		centralPlane: { projectURL: environment.SUPABASE_URL, publishableKey: environment.SUPABASE_PUBLISHABLE_KEY },
		gatewayURL: environment.GATEWAY_URL
	});
	if (!configuration.success) error(503, 'the company computer connection is not configured');
	const issued = await issueAgentKey(member.record, member.companyID, companyComputerName, { replaceStanding: replaceExisting });
	return { ...configuration.data, agentKey: issued.apiKey };
}
