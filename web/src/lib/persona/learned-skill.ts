import { z } from 'zod';

export const learnedSkillStates = ['offered', 'unverified', 'retired'] as const;
export const learnedSkillTrialRoles = ['evidence', 'regression'] as const;
export const learnedSkillTrialVerdicts = ['helped', 'same', 'hurt', 'unrehearsed'] as const;

const learnedSkillTrialSchema = z.object({
	taskID: z.string(),
	role: z.enum(learnedSkillTrialRoles),
	verdict: z.enum(learnedSkillTrialVerdicts),
	reason: z.string()
});

export const learnedSkillSchema = z.object({
	id: z.string(),
	version: z.number().int(),
	audience: z.string(),
	description: z.string(),
	instruction: z.string(),
	evidenceIDs: z.array(z.string()).nullish(),
	reason: z.string().optional(),
	verification: z.string().optional(),
	status: z.string(),
	protected: z.boolean(),
	createdAt: z.string().optional(),
	updatedAt: z.string().optional(),
	retiredAt: z.string().optional(),
	state: z
		.enum(learnedSkillStates)
		.optional()
		.describe('offered: the agent uses it. unverified: learned before rehearsal checks existed, so it is not used. retired: taken out of use.'),
	trials: z
		.array(learnedSkillTrialSchema)
		.optional()
		.describe('The past requests re-run with and without the skill before it was adopted, each with the verdict and the reason.')
});

export const learningSettingsSchema = z.object({
	enabled: z.boolean(),
	activeLimit: z.number().int()
});

export const learningOverviewSchema = z.object({
	skills: z.array(learnedSkillSchema),
	settings: learningSettingsSchema,
	activeCount: z.number().int()
});

export const learnedSkillVersionsSchema = z.object({
	versions: z.array(learnedSkillSchema).describe('Every version kept, newest first. The first is the one in force.')
});

export type LearnedSkillState = (typeof learnedSkillStates)[number];
export type LearnedSkillTrialVerdict = (typeof learnedSkillTrialVerdicts)[number];
export type LearnedSkillTrial = z.infer<typeof learnedSkillTrialSchema>;
export type LearnedSkill = z.infer<typeof learnedSkillSchema>;
export type LearningSettings = z.infer<typeof learningSettingsSchema>;
export type LearningOverview = z.infer<typeof learningOverviewSchema>;
