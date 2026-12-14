import { mostSeatsTheAppSells, seatSubscriptionProductID } from '../src/lib/company/app-store-products';
import { appStoreConnectFromArguments, related, stepAtMost } from './app-store-connect';

const usage = `Registers the per-seat monthly subscriptions the iPhone app sells, one product per seat count.

bun scripts/register-app-store-seat-subscriptions.ts --issuer-id <id> --key-id <id> --key-path <AuthKey.p8> [--dry-run]

It is safe to run again: a group or product that already exists is kept, and a product that already has
a price is left alone. Apple sells only fixed price steps, so a seat count whose exact price has no step
takes the highest step below it, and the app never costs more than the web. A product ID can never be
reused once created, even after deletion.`;

const pricePerSeat = { KOR: 19000, USA: 19 } as const;
const groupReferenceName = 'Intern Kim seats';
type Territory = keyof typeof pricePerSeat;
const territories = Object.keys(pricePerSeat) as Territory[];

const { isDryRun, ask, every, create, appID: appIDOfTheApp } = await appStoreConnectFromArguments(usage);

async function seatGroup(appID: string): Promise<string> {
	const groups = await every(`/v1/apps/${appID}/subscriptionGroups?limit=200`);
	const existing = groups.find((group) => group.attributes?.referenceName === groupReferenceName);
	if (existing) return existing.id;
	const groupID = await create('subscriptionGroups', { referenceName: groupReferenceName }, { app: related('apps', appID) });
	for (const [locale, name] of [['ko', '인턴킴 구독'], ['en-US', 'Intern Kim subscription']]) {
		await create('subscriptionGroupLocalizations', { locale, name }, { subscriptionGroup: related('subscriptionGroups', groupID) });
	}
	return groupID;
}

async function seatSubscription(groupID: string, seats: number, existing: Map<string, string>): Promise<{ id: string; isNew: boolean }> {
	const productID = seatSubscriptionProductID(seats);
	const known = existing.get(productID);
	if (known) {
		await completeSubscription(known, seats);
		return { id: known, isNew: false };
	}
	const id = await create(
		'subscriptions',
		{
			name: `Seats ${seats}`,
			productId: productID,
			subscriptionPeriod: 'ONE_MONTH',
			familySharable: false,
			groupLevel: mostSeatsTheAppSells + 1 - seats
		},
		{ group: related('subscriptionGroups', groupID) }
	);
	await completeSubscription(id, seats);
	return { id, isNew: true };
}

async function completeSubscription(id: string, seats: number): Promise<void> {
	const localizations = [
		['ko', `인턴킴 ${seats}명`, `${seats}명이 함께 쓰는 인턴킴 월 구독`],
		['en-US', `Intern Kim, ${seats} ${seats === 1 ? 'seat' : 'seats'}`, `Monthly Intern Kim for ${seats} ${seats === 1 ? 'person' : 'people'}`]
	];
	const held = isDryRun && id.startsWith('dry-run')
		? new Set<string>()
		: new Set((await every(`/v1/subscriptions/${id}/subscriptionLocalizations?limit=50`)).map((localization) => String(localization.attributes?.locale)));
	for (const [locale, name, description] of localizations) {
		if (held.has(locale)) continue;
		await create('subscriptionLocalizations', { locale, name, description }, { subscription: related('subscriptions', id) });
	}
	if (!isDryRun && (await isAvailable(id))) return;
	await create(
		'subscriptionAvailabilities',
		{ availableInNewTerritories: false },
		{
			subscription: related('subscriptions', id),
			availableTerritories: { data: territories.map((territory) => ({ type: 'territories', id: territory })) }
		}
	);
}

async function isAvailable(subscriptionID: string): Promise<boolean> {
	try {
		await ask('GET', `/v1/subscriptions/${subscriptionID}/subscriptionAvailability`);
		return true;
	} catch (failure) {
		if (failure instanceof Error && failure.message.includes('answered 404')) return false;
		throw failure;
	}
}

async function pricePoints(subscriptionID: string, territory: Territory): Promise<Map<number, string>> {
	const points = await every(`/v1/subscriptions/${subscriptionID}/pricePoints?filter[territory]=${territory}&limit=200`);
	return new Map(points.map((point) => [Number(point.attributes?.customerPrice), point.id]));
}

async function hasAPrice(subscriptionID: string): Promise<boolean> {
	return (await every(`/v1/subscriptions/${subscriptionID}/prices?limit=1`)).length > 0;
}

const groupID = await seatGroup(await appIDOfTheApp());
const existing = new Map(
	isDryRun && groupID.startsWith('dry-run')
		? []
		: (await every(`/v1/subscriptionGroups/${groupID}/subscriptions?limit=200`)).map((product) => [String(product.attributes?.productId), product.id])
);

const first = await seatSubscription(groupID, 1, existing);
if (isDryRun && first.isNew) {
	console.log(`dry run: would then create seats 2 to ${mostSeatsTheAppSells} and price each at ${JSON.stringify(pricePerSeat)} per seat`);
	process.exit(0);
}
const grid = new Map(await Promise.all(territories.map(async (territory) => [territory, await pricePoints(first.id, territory)] as const)));

for (let seats = 1; seats <= mostSeatsTheAppSells; seats += 1) {
	const subscription = seats === 1 ? first : await seatSubscription(groupID, seats, existing);
	if (!subscription.isNew && !isDryRun && (await hasAPrice(subscription.id))) {
		console.log(`seats ${seats}: already priced`);
		continue;
	}
	const points = subscription.id === first.id ? grid : new Map(await Promise.all(territories.map(async (territory) => [territory, await pricePoints(subscription.id, territory)] as const)));
	const chosen: string[] = [];
	for (const territory of territories) {
		const [price, pointID] = stepAtMost(points.get(territory) ?? new Map(), seats * pricePerSeat[territory]);
		chosen.push(`${territory} ${price}`);
		await create('subscriptionPrices', { startDate: null, preserveCurrentPrice: false }, {
			subscription: related('subscriptions', subscription.id),
			subscriptionPricePoint: related('subscriptionPricePoints', pointID)
		});
	}
	console.log(`seats ${seats}: ${chosen.join(', ')}`);
}
