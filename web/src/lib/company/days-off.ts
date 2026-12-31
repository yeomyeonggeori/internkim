import { invokeTool } from '$lib/public-api-call';
import type { DaysOff } from './days-off-contract';

type DaysOffAsked = { firstDay: string; lastDay: string };

export function readDaysOff({ firstDay, lastDay }: DaysOffAsked): Promise<DaysOff> {
	return invokeTool<DaysOff>('company_holiday_list', { from: firstDay, to: lastDay });
}
