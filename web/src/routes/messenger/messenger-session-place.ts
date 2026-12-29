export type MessengerSessionPlace =
	| { kind: 'channel-list' }
	| { kind: 'inbox'; entryID?: string }
	| { kind: 'channel'; channelID: string };

export type InitialMessengerPlaceInput = {
	hasRequestedChannel: boolean;
	isSinglePane: boolean;
	canUseInbox: boolean;
	remembered: MessengerSessionPlace | undefined;
};

export type InitialMessengerPlace = {
	isInboxOpen: boolean;
	isShowingChannelListOnPhone: boolean;
	rememberedChannelID: string | undefined;
	rememberedInboxEntryID: string | undefined;
};

let rememberedPlace: MessengerSessionPlace | undefined;

export function readRememberedMessengerPlace(): MessengerSessionPlace | undefined {
	return rememberedPlace;
}

export function rememberMessengerPlace(place: MessengerSessionPlace): void {
	rememberedPlace = place;
}

export function forgetRememberedMessengerPlace(): void {
	rememberedPlace = undefined;
}

export function initialMessengerPlaceOf(input: InitialMessengerPlaceInput): InitialMessengerPlace {
	if (input.hasRequestedChannel) {
		return {
			isInboxOpen: false,
			isShowingChannelListOnPhone: false,
			rememberedChannelID: undefined,
			rememberedInboxEntryID: undefined
		};
	}

	const remembered = input.remembered;
	if (remembered) {
		if (remembered.kind === 'channel') {
			return {
				isInboxOpen: false,
				isShowingChannelListOnPhone: false,
				rememberedChannelID: remembered.channelID,
				rememberedInboxEntryID: undefined
			};
		}
		if (remembered.kind === 'inbox' && input.canUseInbox) {
			return {
				isInboxOpen: true,
				isShowingChannelListOnPhone: false,
				rememberedChannelID: undefined,
				rememberedInboxEntryID: remembered.entryID
			};
		}
		if (remembered.kind === 'channel-list' && input.isSinglePane) {
			return {
				isInboxOpen: false,
				isShowingChannelListOnPhone: true,
				rememberedChannelID: undefined,
				rememberedInboxEntryID: undefined
			};
		}
	}

	if (input.isSinglePane) {
		return {
			isInboxOpen: false,
			isShowingChannelListOnPhone: true,
			rememberedChannelID: undefined,
			rememberedInboxEntryID: undefined
		};
	}

	return {
		isInboxOpen: input.canUseInbox,
		isShowingChannelListOnPhone: false,
		rememberedChannelID: undefined,
		rememberedInboxEntryID: undefined
	};
}
