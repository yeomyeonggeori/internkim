import { z } from 'zod';

export const installedSkillSchema = z.object({
	name: z.string(),
	description: z.string().optional(),
	path: z.string().describe("Where the skill's instructions are on the company's computer."),
	isLoaded: z.boolean().describe('True when the agent can follow the skill. False when something it needs is missing here.'),
	toolReferences: z.array(z.string()).optional().describe('The tools its instructions name.'),
	missingEnvironmentVariables: z.array(z.string()).optional().describe('Settings the skill needs and this computer lacks.'),
	missingAnyFilePaths: z.array(z.string()).optional().describe('Files of which the skill needs at least one, and none is there.')
});

export type InstalledSkill = z.infer<typeof installedSkillSchema>;
