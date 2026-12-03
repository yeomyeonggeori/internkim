/// <reference lib="dom.asynciterable" />
import type { WorkersAI } from '$lib/server/residual-personal-data';
import type { CompanyCallsBinding } from '$lib/server/public-api/company-call';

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
				COMPANY_CALLS?: CompanyCallsBinding;
			};
		}
	}
}

export {};
