import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

const offerSchema = z.object({ box_key: z.string().nullable() });

export type CloudKimOffer = { boxKey: string | null };

export async function cloudKimOfferOf(client: SupabaseClient, companyID: string): Promise<CloudKimOffer | null> {
	const { data, error } = await client.from('cloud_kim').select('box_key').eq('company_id', companyID).maybeSingle();
	if (error) throw new Error(`cloud kim of ${companyID}: ${error.message}`);
	return data ? { boxKey: offerSchema.parse(data).box_key } : null;
}
