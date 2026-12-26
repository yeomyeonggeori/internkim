/// <reference lib="dom.asynciterable" />
import type { WorkersAI } from '$lib/server/residual-personal-data';
import type { CompanyCallsBinding } from '$lib/server/public-api/company-call';
import type { CloudKimBinding } from '$lib/server/cloud-kim';
import type { Locale } from '$lib/i18n/locale';

declare global {
	namespace App {
		interface Locals {
			locale: Locale;
		}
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
				CLOUD_KIM?: CloudKimBinding;
			};
		}
	}
}

export {};
