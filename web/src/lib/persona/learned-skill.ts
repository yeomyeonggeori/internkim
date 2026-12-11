export const learnedSkillStates = ['offered', 'unverified', 'retired'] as const;
export const learnedSkillTrialRoles = ['evidence', 'regression'] as const;
export const learnedSkillTrialVerdicts = ['helped', 'same', 'hurt', 'unrehearsed'] as const;

export type LearnedSkillState = (typeof learnedSkillStates)[number];
export type LearnedSkillTrialRole = (typeof learnedSkillTrialRoles)[number];
export type LearnedSkillTrialVerdict = (typeof learnedSkillTrialVerdicts)[number];

export type LearnedSkillTrial = {
	taskID: string;
	role: LearnedSkillTrialRole;
	verdict: LearnedSkillTrialVerdict;
	reason: string;
};
