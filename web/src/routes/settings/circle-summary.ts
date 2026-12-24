import { categoryName, type DataRoomCategory } from '$lib/data-room/model';
import type { ListedCircle } from '$lib/data-room/schemas';
import type { dataRoomText } from '$lib/data-room/text';
import type { PageText } from '$lib/i18n/page-text.svelte';
import { memberLabel, type CompanyMember } from './company-member';

type CircleSummaryText = Pick<
	PageText<typeof dataRoomText>,
	| 'circleHasChannel'
	| 'circleHasNoChannel'
	| 'circleHasNobody'
	| 'circleOpensChannel'
	| 'circleOthers'
	| 'circleReads'
	| 'circleReadsNothing'
>;

const namedMemberLimit = 5;

function peopleIn(circle: ListedCircle, members: CompanyMember[], text: CircleSummaryText): string {
	const names = members.filter((member) => circle.memberIDs.includes(member.id)).map(memberLabel);
	if (names.length === 0) return text.circleHasNobody;
	const named = names.slice(0, namedMemberLimit).join(', ');
	if (names.length <= namedMemberLimit) return named;
	return text.circleOthers.replace('{names}', named).replace('{count}', String(names.length - namedMemberLimit));
}

function channelOf(circle: ListedCircle, text: CircleSummaryText): string {
	if (circle.channelName === null) return text.circleHasNoChannel;
	return circle.channelID === null ? text.circleOpensChannel : text.circleHasChannel;
}

function categoriesOf(circle: ListedCircle, categories: DataRoomCategory[], locale: string, text: CircleSummaryText): string {
	const names = categories
		.filter((category) => circle.readableCategories.includes(category.code))
		.map((category) => categoryName(category, locale));
	return names.length === 0 ? text.circleReadsNothing : text.circleReads.replace('{categories}', names.join(', '));
}

export function circleSummary(
	circle: ListedCircle,
	known: { members?: CompanyMember[]; categories?: DataRoomCategory[] },
	locale: string,
	text: CircleSummaryText
): string {
	return [
		known.members && peopleIn(circle, known.members, text),
		channelOf(circle, text),
		known.categories && categoriesOf(circle, known.categories, locale, text)
	]
		.filter(Boolean)
		.join(' · ');
}
