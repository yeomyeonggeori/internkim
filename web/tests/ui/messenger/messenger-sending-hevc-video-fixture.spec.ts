import { test } from '@playwright/test';
import { expectStoredVideo, sendFixtureVideo } from './messenger-video-send';

const chromeLaunchWithoutCodeSignClone = {
	channel: 'chrome',
	launchOptions: { args: ['--disable-features=MacAppCodeSignClone'] }
};

test.use(chromeLaunchWithoutCodeSignClone);

test('an HEVC video is sent re-encoded as H.264 MP4 in Google Chrome', async ({ page }) => {
	expectStoredVideo(await sendFixtureVideo(page, 'sample-hevc.mp4', 'video/mp4'));
});
