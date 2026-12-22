import type { DraftPopoverState } from './calendar-draft-popover-state';
import type { DraftPopoverText } from './calendar-draft-popover-text';
import type { CalendarParticipant } from './calendar-participants';

export type CalendarDraftProps = {
	popover: DraftPopoverState;
	calendarOptions: { id: string; name: string }[];
	participantCandidates: CalendarParticipant[];
	dialogLabel: string;
	localeCode: string;
	text: DraftPopoverText;
	updatePopover: (changes: Partial<DraftPopoverState>) => void;
	savePopover: () => void;
	cancelPopover: () => void;
	deletePopover: () => void;
};
