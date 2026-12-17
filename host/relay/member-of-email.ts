import type { SupabaseClient } from '@supabase/supabase-js';

export async function activeMemberIDOfEmail(client: SupabaseClient, companyID: string, email: string): Promise<string | null> {
	const member = await client
		.from('member')
		.select('id')
		.eq('company_id', companyID)
		.eq('email', email)
		.eq('status', 'active')
		.maybeSingle<{ id: string }>();
	if (member.error) throw new Error(`the active member of company ${companyID} with email ${email} could not be read: ${member.error.message}`);
	return member.data?.id ?? null;
}
