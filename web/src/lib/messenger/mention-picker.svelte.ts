import {
	everyoneLabel,
	matchingMentions,
	mentionCandidates,
	type MentionCandidate,
	type MentionPerson
} from './mention-candidates';
import {
	mentionFragmentAt,
	mentionsToSend,
	mentionWritten,
	type ChosenMention,
	type DraftMentions,
	type MentionFragment,
	type WrittenMention
} from './mention-draft';
import type { MentionLabel } from './mention-text';

export function createMentionPicker(people: () => MentionPerson[], isGroup: () => boolean) {
	let rows = $state<MentionCandidate[]>([]);
	let active = $state(0);
	let fragment = $state<MentionFragment | undefined>(undefined);
	let chosen = $state<ChosenMention[]>([]);

	function close(): void {
		rows = [];
		active = 0;
		fragment = undefined;
	}

	return {
		get rows(): MentionCandidate[] {
			return rows;
		},
		get active(): number {
			return active;
		},
		get labels(): MentionLabel[] {
			return chosen.map((mention) => ({
				label: mention.label,
				...(mention.externalID ? { externalID: mention.externalID } : {})
			}));
		},
		get isOpen(): boolean {
			return rows.length > 0;
		},
		close,
		forget(): void {
			chosen = [];
			close();
		},
		remember(mentions: DraftMentions | undefined): void {
			if (!mentions) return;
			chosen = mentionCandidates(people(), isGroup())
				.filter((candidate) =>
					candidate.isEveryone
						? mentions.isEveryone
						: mentions.externalIDs.includes(candidate.person?.externalID ?? '')
				)
				.map(asChosen);
		},
		reopen(text: string, cursor: number): void {
			const opening = mentionFragmentAt(text, cursor);
			if (!opening) return close();
			const matched = matchingMentions(mentionCandidates(people(), isGroup()), opening.query);
			if (matched.length === 0) return close();
			fragment = opening;
			rows = matched;
			active = 0;
		},
		moveBy(step: number): void {
			if (rows.length === 0) return;
			active = (active + step + rows.length) % rows.length;
		},
		take(cursor: number, candidate?: MentionCandidate): WrittenMention | undefined {
			const taken = candidate ?? rows[active];
			if (!taken || !fragment) return undefined;
			const written = mentionWritten(cursor, fragment, taken.label);
			chosen = [...chosen, asChosen(taken)];
			close();
			return written;
		},
		mentionsIn(text: string): DraftMentions {
			return mentionsToSend(text, chosen);
		}
	};
}

export function mentionLabelsOf(
	mentions: DraftMentions | undefined,
	personOf: (externalID: string) => MentionPerson | undefined
): MentionLabel[] {
	if (!mentions) return [];
	const named = mentions.externalIDs.flatMap((externalID) => {
		const person = personOf(externalID);
		if (!person || person.name.trim() === '') return [];
		return (person.writtenNames ?? [person.name]).map((label) => ({ label, shownAs: person.name, externalID }));
	});
	return mentions.isEveryone ? [{ label: everyoneLabel }, ...named] : named;
}

function asChosen(candidate: MentionCandidate): ChosenMention {
	return {
		key: candidate.key,
		label: candidate.label,
		externalID: candidate.isEveryone ? undefined : candidate.person?.externalID,
		isEveryone: candidate.isEveryone
	};
}
