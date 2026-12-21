import { controlPlane } from '../src/lib/server/control-plane';
import { followSeats } from '../src/lib/server/stripe-seats';

const isDryRun = process.argv.includes('--dry-run');
const projectURL = process.env.SUPABASE_URL ?? '';
const serviceRoleKey = process.env.SUPABASE_SECRET_KEY ?? '';
const secretKey = process.env.STRIPE_SECRET_KEY ?? '';
if (!projectURL || !serviceRoleKey || !secretKey) throw new Error('needs SUPABASE_URL, SUPABASE_SECRET_KEY and STRIPE_SECRET_KEY');

const client = controlPlane({ projectURL, serviceRoleKey });
const { data: companies, error } = await client.from('company').select('id').not('stripe_subscription_id', 'is', null);
if (error) throw new Error(`reading the subscribed companies: ${error.message}`);

for (const company of companies) {
	const outcome = await followSeats(client, secretKey, company.id, { isDryRun });
	console.log(`${isDryRun ? 'would be' : 'is'} ${outcome}: company ${company.id}`);
}
console.log(`subscribed companies: ${companies.length}`);
