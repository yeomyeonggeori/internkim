import { invokeTool } from '$lib/public-api-call';
import { deviceTimeZone } from './viewer-time-zone';

type DirectoryAnswer = {
	requesterID: string;
	people: { personID: string; timeZone?: string }[];
};

let savedForEmail = '';

export async function keepDeviceTimeZoneSaved(email: string): Promise<void> {
	const deviceZone = deviceTimeZone();
	if (!email || !deviceZone || email === savedForEmail) return;
	savedForEmail = email;
	try {
		const directory = await invokeTool<DirectoryAnswer>('person_list', { searchText: email });
		const storedZone = directory.people.find((person) => person.personID === directory.requesterID)?.timeZone ?? '';
		if (storedZone === deviceZone) return;
		await invokeTool('person_time_zone_update', { timeZone: deviceZone });
	} catch (failure) {
		savedForEmail = '';
		throw failure;
	}
}
