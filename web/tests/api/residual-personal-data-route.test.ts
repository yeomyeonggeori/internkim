import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { controlPlane, provisionCompany } from '../../src/lib/server/control-plane';
import type { WorkersAI } from '../../src/lib/server/residual-personal-data';
import { claimABoxWithItsSession } from '../support/a-claimed-box';
import { projectURL, publishableKey, serviceRoleKey, signingKey } from '../support/supabase-environment';

mock.module('$env/dynamic/private', () => ({
	env: { SUPABASE_URL: projectURL, SUPABASE_SECRET_KEY: serviceRoleKey, SUPABASE_PUBLISHABLE_KEY: publishableKey, SUPABASE_JWT_SIGNING_KEY: signingKey }
}));

const { POST: checkResidualPersonalData } = await import('../../src/routes/api/agent/residual-personal-data/+server');

const networkHookTimeout = 60_000;
const client = controlPlane({ projectURL, serviceRoleKey });
const slug = `residual-personal-data-${Date.now()}`;
const environment = {
	SUPABASE_URL: projectURL,
	SUPABASE_PUBLISHABLE_KEY: publishableKey,
	SUPABASE_SECRET_KEY: serviceRoleKey,
	SUPABASE_JWT_SIGNING_KEY: signingKey
};

let companyID = '';
let hostSession = '';

type AskedRun = { model: string; input: Record<string, unknown> };

function workersAIAnswering(probability: number, asked: AskedRun[]): WorkersAI {
	return {
		async run(model, input) {
			asked.push({ model, input });
			return { model: 'clef-flash', answers: { personal: { type: 'noul', noul: probability } }, usage: { input_tokens: 40, output_tokens: 0 } };
		}
	};
}

async function answerTo(body: Record<string, unknown>, options: { bearer?: string; ai?: WorkersAI } = {}): Promise<{ status: number; body: unknown }> {
	const request = new Request('https://intern.example.test/api/agent/residual-personal-data', {
		method: 'POST',
		headers: { authorization: `Bearer ${options.bearer ?? hostSession}`, 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	const event = { request, platform: { env: { ...environment, AI: options.ai } } };
	try {
		const response = await checkResidualPersonalData(event as unknown as Parameters<typeof checkResidualPersonalData>[0]);
		return { status: response.status, body: await response.json() };
	} catch (refusal) {
		return { status: (refusal as { status: number }).status, body: null };
	}
}

beforeAll(async () => {
	const provisioned = await provisionCompany(
		client,
		{ name: 'Residual Personal Data', slug, country: 'KR', locale: 'ko', timezone: 'Asia/Seoul' },
		`${slug}-admin@example.test`
	);
	companyID = provisioned.companyID;
	hostSession = (await claimABoxWithItsSession({ projectURL, serviceRoleKey, signingKey }, companyID)).session.accessToken;
}, networkHookTimeout);

afterAll(async () => {
	await client.from('company').delete().eq('id', companyID);
}, networkHookTimeout);

describe('the company computer asks whether personal data is left in what a model would read', () => {
	test('answers with the probability Clef gives for the text as sent', async () => {
		const asked: AskedRun[] = [];
		const text = '이샘플 님 자택은 서울 마포구 월드컵로 12길 34이고 번호는 {{hidden}}입니다.';

		const answer = await answerTo({ text }, { ai: workersAIAnswering(0.93, asked) });

		expect(answer).toEqual({ status: 200, body: { model: '@cf/cloudflare/clef-flash', probability: 0.93 } });
		expect(asked).toHaveLength(1);
		expect(asked[0].model).toBe('@cf/cloudflare/clef-flash');
		expect(asked[0].input.state).toBe(text);
	});

	test('refuses a caller who does not hold the company computer credential, before Clef reads anything', async () => {
		const asked: AskedRun[] = [];

		const answer = await answerTo({ text: '박예시 대리 병가 중' }, { bearer: 'ik_not-a-host-credential', ai: workersAIAnswering(0.9, asked) });

		expect(answer.status).toBe(403);
		expect(asked).toHaveLength(0);
	});

	test('refuses a check that carries no text', async () => {
		expect((await answerTo({ text: '  ' }, { ai: workersAIAnswering(0.1, []) })).status).toBe(400);
	});

	test('says Workers AI is missing on a deployment that does not bind it', async () => {
		expect((await answerTo({ text: '회의는 화요일입니다.' })).status).toBe(503);
	});
});
