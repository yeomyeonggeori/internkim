import { beforeEach, describe, expect, test } from 'bun:test';
import {
	forgetRememberedMessengerPlace,
	initialMessengerPlaceOf,
	readRememberedMessengerPlace,
	rememberMessengerPlace
} from '../../../src/routes/messenger/messenger-session-place';

describe('messenger session place', () => {
	beforeEach(() => {
		forgetRememberedMessengerPlace();
	});

	test('fresh mobile open starts on the full-screen channel list', () => {
		expect(
			initialMessengerPlaceOf({
				hasRequestedChannel: false,
				isSinglePane: true,
				canUseInbox: true,
				remembered: undefined
			})
		).toEqual({
			isInboxOpen: false,
			isShowingChannelListOnPhone: true,
			rememberedChannelID: undefined,
			rememberedInboxEntryID: undefined
		});
	});

	test('fresh desktop open starts on the inbox when available', () => {
		expect(
			initialMessengerPlaceOf({
				hasRequestedChannel: false,
				isSinglePane: false,
				canUseInbox: true,
				remembered: undefined
			})
		).toEqual({
			isInboxOpen: true,
			isShowingChannelListOnPhone: false,
			rememberedChannelID: undefined,
			rememberedInboxEntryID: undefined
		});
	});

	test('returning within the same session restores the last channel on both mobile and desktop', () => {
		for (const isSinglePane of [true, false]) {
			expect(
				initialMessengerPlaceOf({
					hasRequestedChannel: false,
					isSinglePane,
					canUseInbox: true,
					remembered: { kind: 'channel', channelID: 'channel-42' }
				})
			).toEqual({
				isInboxOpen: false,
				isShowingChannelListOnPhone: false,
				rememberedChannelID: 'channel-42',
				rememberedInboxEntryID: undefined
			});
		}
	});

	test('returning within the same session restores the inbox and chosen entry', () => {
		expect(
			initialMessengerPlaceOf({
				hasRequestedChannel: false,
				isSinglePane: true,
				canUseInbox: true,
				remembered: { kind: 'inbox', entryID: 'entry-7' }
			})
		).toEqual({
			isInboxOpen: true,
			isShowingChannelListOnPhone: false,
			rememberedChannelID: undefined,
			rememberedInboxEntryID: 'entry-7'
		});
	});

	test('explicit requested channel overrides remembered place', () => {
		expect(
			initialMessengerPlaceOf({
				hasRequestedChannel: true,
				isSinglePane: true,
				canUseInbox: true,
				remembered: { kind: 'channel-list' }
			})
		).toEqual({
			isInboxOpen: false,
			isShowingChannelListOnPhone: false,
			rememberedChannelID: undefined,
			rememberedInboxEntryID: undefined
		});
	});

	test('module memory stores and clears the remembered place', () => {
		expect(readRememberedMessengerPlace()).toBeUndefined();
		rememberMessengerPlace({ kind: 'channel', channelID: 'channel-1' });
		expect(readRememberedMessengerPlace()).toEqual({ kind: 'channel', channelID: 'channel-1' });
		forgetRememberedMessengerPlace();
		expect(readRememberedMessengerPlace()).toBeUndefined();
	});
});
