import { deviceTimeZone, timeIn } from '../time';

export { deviceTimeZone };

export function viewerTimeOf(instant: string | Date): string {
	return timeIn(deviceTimeZone() || 'UTC', instant);
}
