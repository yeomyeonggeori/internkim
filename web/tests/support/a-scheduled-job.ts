import { SQL } from 'bun';
import { localDatabaseURL } from '../../../supabase/scripts/local-database-url';

export async function requestOfAScheduledJob(url: string, body: unknown, job = new URL(url).pathname.split('/').at(-1)): Promise<Request> {
	const database = new SQL(localDatabaseURL, { max: 1 });
	const [signed] = await database`
		select internal.headers_of_a_scheduled_job(${job}, sent.body) as headers, sent.body::text as body
		from (select ${JSON.stringify(body)}::text::jsonb as body) as sent`;
	await database.close();
	return new Request(url, { method: 'POST', headers: signed.headers, body: signed.body });
}
