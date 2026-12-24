import { chromium, type Locator, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { createInterface } from 'node:readline';
import { hostSetupText } from '../src/routes/settings/setup/text';

type Answer = Record<string, unknown>;

const settings = {
	appURL: required('PASSKEY_SESSION_APP_URL'),
	projectURL: required('PASSKEY_SESSION_PROJECT_URL'),
	publishableKey: required('PASSKEY_SESSION_PUBLISHABLE_KEY'),
	email: required('PASSKEY_SESSION_EMAIL'),
	password: required('PASSKEY_SESSION_PASSWORD')
};

const longestWaitMilliseconds = 100_000;

function required(name: string): string {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`set ${name}`);
	return value;
}

function inEitherLanguage(pick: (text: (typeof hostSetupText)['en']) => string): RegExp {
	const escaped = [pick(hostSetupText.en), pick(hostSetupText.ko)].map((said) => said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
	return new RegExp(escaped.join('|'));
}

async function signedInSession() {
	const client = createClient(settings.projectURL, settings.publishableKey, { auth: { persistSession: false } });
	const { data, error } = await client.auth.signInWithPassword({ email: settings.email, password: settings.password });
	if (error || !data.session) throw new Error(`${settings.email} could not sign in: ${error?.message ?? 'no session'}`);
	return data.session;
}

async function openTheSetupPage(): Promise<{ page: Page; authenticator: string; prfSupported: boolean }> {
	const browser = await chromium.launch();
	const context = await browser.newContext({ baseURL: settings.appURL });
	const authKey = `sb-${new URL(settings.projectURL).hostname.split('.')[0]}-auth-token`;
	await context.addInitScript(({ authKey, session }) => {
		if (!localStorage.getItem(authKey)) localStorage.setItem(authKey, JSON.stringify(session));
	}, { authKey, session: await signedInSession() });
	const page = await context.newPage();
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			ctap2Version: 'ctap2_1',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true,
			hasPrf: true
		}
	});
	await page.goto('/settings/setup');
	const prfSupported = await page.evaluate(async () => {
		const capabilities = await (PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }).getClientCapabilities?.();
		return capabilities?.['extension:prf'] ?? null;
	});
	return { page, authenticator: authenticatorId, prfSupported: prfSupported !== false };
}

async function isShown(locator: Locator): Promise<boolean> {
	return locator.isVisible().catch(() => false);
}

async function keepTheCompanyKey(page: Page): Promise<Answer> {
	await page.goto('/settings/setup');
	const kept = page.getByText(inEitherLanguage((text) => text.companyKeyKept));
	const asked = page.getByText(inEitherLanguage((text) => text.companyKeyAsked));
	const keep = page.getByRole('button', { name: inEitherLanguage((text) => text.companyKeyKeep) });
	await kept.or(asked).or(keep).first().waitFor({ timeout: longestWaitMilliseconds });
	if (await isShown(keep)) await keep.click();
	await kept.waitFor({ timeout: longestWaitMilliseconds });
	return { kept: true };
}

async function unsealForTheWaitingBox(page: Page): Promise<Answer> {
	await page.goto('/settings/setup');
	const unseal = page.getByRole('button', { name: inEitherLanguage((text) => text.companyKeyUnseal) });
	await unseal.first().click({ timeout: longestWaitMilliseconds });
	await unseal.first().waitFor({ state: 'detached', timeout: longestWaitMilliseconds });
	const refused = await page.locator('main').getByRole('alert').allInnerTexts();
	return { unsealed: refused.length === 0, refused };
}

async function answer(page: Page, command: string): Promise<Answer> {
	try {
		if (command === 'keep') return await keepTheCompanyKey(page);
		if (command === 'unseal') return await unsealForTheWaitingBox(page);
		return { refused: `no such command ${command}; the commands are keep and unseal` };
	} catch (failure) {
		const visible = await page.locator('main').innerText().catch(() => 'no main');
		return { refused: failure instanceof Error ? failure.message : String(failure), visible: visible.slice(0, 2000) };
	}
}

const { page, authenticator, prfSupported } = await openTheSetupPage();
for await (const line of createInterface({ input: process.stdin })) {
	const command = line.trim();
	console.log(JSON.stringify({ command, authenticator, prfSupported, ...(await answer(page, command)) }));
}
process.exit(0);
