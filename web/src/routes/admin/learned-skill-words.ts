import { currentLocale } from '$lib/i18n/locale.svelte';
import { createPageText } from '$lib/i18n/page-text.svelte';
import type { LearnedSkillTrial, LearnedSkillTrialVerdict } from '$lib/persona/learned-skill';
import { shortDay } from '../settings/short-day';
import type { LearnedSkill } from './learned-skills-api';
import { learnedSkillsText } from './learned-skills-text';

const text = createPageText(learnedSkillsText);
const yearOfAnUnsetDate = 1;

function counted(template: string, count: number): string {
	return template.replace('{count}', String(count));
}

function trialsWith(verdict: LearnedSkillTrialVerdict, trials: LearnedSkillTrial[]): number {
	return trials.filter((trial) => trial.verdict === verdict).length;
}

function dayOf(moment = ''): string {
	return new Date(moment).getFullYear() > yearOfAnUnsetDate ? shortDay(moment, currentLocale.value) : '';
}

export function procedureTitleOf(skill: LearnedSkill): string {
	return skill.description.trim() || skill.id;
}

export function audienceOf(skill: LearnedSkill): string {
	if (skill.audience === 'company') return text.companyAudience;
	return skill.audience.startsWith('person:') ? text.personalAudience : text.scopedAudience;
}

export function versionOf(skill: LearnedSkill): string {
	return text.version.replace('{version}', String(skill.version));
}

export function lastChangeOf(skill: LearnedSkill): string {
	return dayOf(skill.updatedAt);
}

export function whyNotInUse(skill: LearnedSkill): string {
	if (skill.state === 'unverified') return text.unverified;
	const retiredDay = dayOf(skill.retiredAt);
	return retiredDay ? text.retiredOn.replace('{date}', retiredDay) : '';
}

export function proofOf(trials: LearnedSkillTrial[]): string {
	const wentBetter = trialsWith('helped', trials) > 0 && trialsWith('hurt', trials) === 0;
	if (!wentBetter) return counted(text.rehearsed, trials.length);
	return counted(text.wentBetter, trials.length - trialsWith('unrehearsed', trials));
}

export function tallyOf(trials: LearnedSkillTrial[]): string {
	const worse = trialsWith('hurt', trials);
	return [counted(text.helped, trialsWith('helped', trials)), worse ? counted(text.worse, worse) : text.noneWorse].join(' · ');
}

export function revisionTitleOf(revision: LearnedSkill, isNewest: boolean): string {
	const use = revision.state === 'offered' ? text.active : text.retired;
	return [versionOf(revision), isNewest ? use : '', revision.reason].filter(Boolean).join(' · ');
}
