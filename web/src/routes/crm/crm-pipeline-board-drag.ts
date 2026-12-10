import type { CRMOpportunityStage } from './crm-types';

export type CRMPipelineBoardMoveRequest = {
	opportunityID: string;
	targetStage: CRMOpportunityStage;
	beforeOpportunityID: string | null;
};
