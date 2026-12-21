import { describe, expect, test } from 'bun:test';
import { appUpdatePlatform } from '../../../src/lib/native-shell/app-update';
import { tellWhenTheAppWasUpdated, type AppVersionMemory } from '../../../src/lib/native-shell/app-update-done';

function memoryHolding(remembered: string | null): AppVersionMemory & { held: () => string | null } {
	let held = remembered;
	return {
		read: () => held,
		write: (version) => {
			held = version;
		},
		held: () => held
	};
}

async function announcementsFor(remembered: string | null, running: string) {
	const memory = memoryHolding(remembered);
	const announced: string[] = [];
	await tellWhenTheAppWasUpdated(appUpdatePlatform, async () => running, memory, (version) => announced.push(version));
	return { announced, remembered: memory.held() };
}

describe('telling the person the app was updated', () => {
	test('announces nothing on a first run and remembers the version', async () => {
		expect(await announcementsFor(null, '1.0.0')).toEqual({ announced: [], remembered: '1.0.0' });
	});

	test('announces the running version when it differs from the remembered one', async () => {
		expect(await announcementsFor('1.0.0', '1.0.1')).toEqual({ announced: ['1.0.1'], remembered: '1.0.1' });
	});

	test('announces nothing when the version is unchanged', async () => {
		expect(await announcementsFor('1.0.1', '1.0.1')).toEqual({ announced: [], remembered: '1.0.1' });
	});

	test('does nothing and never reads the version off the Mac', async () => {
		const memory = memoryHolding('1.0.0');
		let versionRead = false;
		const announced: string[] = [];
		await tellWhenTheAppWasUpdated(
			'ios',
			async () => {
				versionRead = true;
				return '1.0.1';
			},
			memory,
			(version) => announced.push(version)
		);
		expect({ versionRead, announced, remembered: memory.held() }).toEqual({ versionRead: false, announced: [], remembered: '1.0.0' });
	});
});
