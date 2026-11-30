/// <reference lib="dom.asynciterable" />
import type { WorkersAI } from '$lib/server/residual-personal-data';

declare global {
	namespace App {
		interface PageState {
			openThreadRootID?: string;
			isPictureOpen?: boolean;
			openAttendanceTeamKey?: string;
		}
		interface Platform {
			context?: Pick<ExecutionContext, 'waitUntil'>;
			env: {
				CLOUDFLARE_DOMAIN: string;
				AI?: WorkersAI;
			};
		}
	}
}

export {};
