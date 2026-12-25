import { expect, test, type Page } from '@playwright/test';
import { prepareWorkspaceLoading, WorkspaceLoadingFixture } from '../shell/workspace-loading-fixture';

class VoiceFixture extends WorkspaceLoadingFixture {
	voice = 'F1';
	readonly spokenWith: unknown[] = [];

	tool(name: string, input: Record<string, unknown>): unknown {
		if (name === 'speech_settings_get') return { voice: this.voice };
		if (name === 'speech_settings_set') {
			this.voice = String(input.voice);
			return { voice: this.voice };
		}
		if (name === 'speech_synthesize') {
			this.spokenWith.push(input.voice);
			return { attachments: [{ contentBase64: '', contentType: 'audio/wav' }] };
		}
		return super.tool(name, input);
	}

	host(capability: string, body: Record<string, unknown>): { status: number; body: unknown } {
		if (capability === 'person.persona.user') return { status: 200, body: { schemaVersion: 1, callMe: '샘플 님' } };
		return super.host(capability, body);
	}
}

test.use({ locale: 'ko-KR' });

async function openMyAgent(page: Page, fixture: VoiceFixture): Promise<void> {
	await prepareWorkspaceLoading(page, fixture);
	await page.goto('/example-co/settings/my-agent/');
}

function voices(page: Page) {
	return page.getByRole('radiogroup', { name: '목소리', exact: true });
}

test('choosing a voice saves it at once, and listening to one does not choose it', async ({ page }) => {
	const fixture = new VoiceFixture();
	await openMyAgent(page, fixture);
	const female = voices(page).getByRole('radio', { name: '여성', exact: true });
	const male = voices(page).getByRole('radio', { name: '남성', exact: true });
	await expect(female).toBeChecked({ timeout: 20000 });

	await voices(page).getByRole('button', { name: '남성 목소리 들어보기', exact: true }).click();
	await expect.poll(() => fixture.spokenWith).toEqual(['M2']);
	await expect(female).toBeChecked();
	expect(fixture.voice).toBe('F1');

	await male.click();
	await expect(male).toBeChecked();
	await expect.poll(() => fixture.voice).toBe('M2');
});

test('a voice that could not be saved goes back to the one in use', async ({ page }) => {
	const fixture = new VoiceFixture();
	fixture.refused.add('speech_settings_set');
	await openMyAgent(page, fixture);
	const female = voices(page).getByRole('radio', { name: '여성', exact: true });
	await expect(female).toBeChecked({ timeout: 20000 });

	await voices(page).getByRole('radio', { name: '남성', exact: true }).click();

	await expect(page.getByText('목소리를 바꾸지 못했어요.', { exact: true })).toBeVisible();
	await expect(female).toBeChecked();
	expect(fixture.voice).toBe('F1');
});
