export type WelcomeSetupActionKey = 'connect' | 'billing' | 'invite';

export type WelcomeSetupHeadingKey = 'ready' | 'needMini' | 'needFund' | 'waitingForAdmin';

export type WelcomeSetupAction = {
	key: WelcomeSetupActionKey;
	path: string;
};

export function resolveWelcomeSetup(input: {
	isAdmin: boolean;
	hasBox: boolean;
	isFunded: boolean;
	isPhoneApp: boolean;
}): {
	isReady: boolean;
	headingKey: WelcomeSetupHeadingKey;
	actions: WelcomeSetupAction[];
} {
	const needMini = !input.hasBox;
	const needFund = !input.isFunded && !input.isPhoneApp;
	const isReady = !needMini && !needFund;

	if (isReady) {
		return { isReady: true, headingKey: 'ready', actions: [] };
	}
	if (!input.isAdmin) {
		return { isReady: false, headingKey: 'waitingForAdmin', actions: [] };
	}

	const headingKey: WelcomeSetupHeadingKey = needMini ? 'needMini' : 'needFund';
	const actions: WelcomeSetupAction[] = [];
	if (needMini) actions.push({ key: 'connect', path: '/settings/host?connect=1' });
	if (needFund) actions.push({ key: 'billing', path: '/settings/billing' });
	actions.push({ key: 'invite', path: '/organization?invite=1' });

	return { isReady: false, headingKey, actions };
}
