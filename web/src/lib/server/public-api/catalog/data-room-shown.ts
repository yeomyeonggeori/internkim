import { z } from 'zod';

import { companyRecordTool } from './data-room';
import type { CapabilityToolDefinition } from './definition';
import { CapabilityModelVisibility } from './protocol';
import { companyAnswerSchema } from '$lib/data-room/company-answer';
import { previewedDataRoomSchema } from '$lib/data-room/schemas';

const includeActivitySchema = z.boolean().describe('true to answer the activity too: attendance today, the task board and what each person completed.').optional();

export const dataRoomCompanyGetInputSchema = z.strictObject({ includeActivity: includeActivitySchema });
export const dataRoomPreviewGetInputSchema = z.strictObject({
	circleID: z.string().min(1).describe('The exact id of the circle, as circle_list shows it.'),
	canDownload: z.boolean().describe('true to read a link that lets its reader download originals. Answered as false when the requester may not create one.').optional(),
	includeActivity: includeActivitySchema
});

export const dataRoomPreviewGetResultSchema = previewedDataRoomSchema.extend({ company: companyAnswerSchema });

const dataRoomTool = companyRecordTool('dataroom', 'data_room', 'Company dataroom');

export const dataRoomShownToolDefinitions: CapabilityToolDefinition[] = [
	{
		...dataRoomTool('dataroom_company_get',
			'Get the company page of the data room as the requester sees it: the profile, metrics by period, milestones and funding, and ownership. Each field belongs to a category, and a field whose category the requester does not read is left out.',
			dataRoomCompanyGetInputSchema, companyAnswerSchema),
		modelVisibility: CapabilityModelVisibility.Hidden
	},
	{
		...dataRoomTool('dataroom_preview_get',
			'Get a preview of what a share link for one circle would show, before dataroom_link_add creates it: the categories, documents and company page its reader sees. Nothing is shared. Refused for a circle that reads more than the requester may share; dataroom_links_get answers the ones that are shareable.',
			dataRoomPreviewGetInputSchema, dataRoomPreviewGetResultSchema),
		modelVisibility: CapabilityModelVisibility.Hidden
	}
];
