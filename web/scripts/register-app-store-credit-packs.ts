import { creditPackProductIDs } from '../src/lib/company/app-store-products';
import { creditTopUpAmounts } from '../src/lib/company/credit-top-up-amounts';
import { appStoreConnectFromArguments, related, stepAtMost } from './app-store-connect';

const usage = `Registers the credit packs the iPhone app sells, one consumable per top-up amount the web offers.

bun scripts/register-app-store-credit-packs.ts --issuer-id <id> --key-id <id> --key-path <AuthKey.p8> [--dry-run]

It is safe to run again: a product that already exists is kept, and one that already has a price is left
alone. Apple sells only fixed price steps, so an amount whose exact price has no step takes the highest step
below it. The credits each pack buys come from the server's STRIPE_TOP_UP_RATES for won, not from here. A
product ID can never be reused once created, even after deletion.`;

const territoryCurrencies = { KOR: 'krw', USA: 'usd' } as const;
type Territory = keyof typeof territoryCurrencies;
const territories = Object.keys(territoryCurrencies) as Territory[];
const centsPerDollar = 100;

const { isDryRun, ask, every, create, appID } = await appStoreConnectFromArguments(usage);

function priceIn(territory: Territory, index: number): number {
	const amount = creditTopUpAmounts[territoryCurrencies[territory]][index] ?? 0;
	return territory === 'USA' ? amount / centsPerDollar : amount;
}

function names(index: number): [string, string, string][] {
	const won = priceIn('KOR', index);
	const dollars = priceIn('USA', index);
	return [
		['ko', `크레딧 ${won / 10000}만원어치`, '인턴킴에서 쓰는 크레딧'],
		['en-US', `$${dollars} of credits`, 'Credits to use in Intern Kim']
	];
}

async function pack(appIDOfTheApp: string, index: number, existing: Map<string, string>): Promise<{ id: string; isNew: boolean }> {
	const productID = creditPackProductIDs[index] ?? '';
	const known = existing.get(productID);
	if (known) return { id: known, isNew: false };
	const id = await create(
		'inAppPurchases',
		{ name: `Credits ${priceIn('KOR', index)}`, productId: productID, inAppPurchaseType: 'CONSUMABLE' },
		{ app: related('apps', appIDOfTheApp) },
		'/v2/inAppPurchases'
	);
	return { id, isNew: true };
}

async function describe(id: string, index: number): Promise<void> {
	const held = isDryRun && id.startsWith('dry-run')
		? new Set<string>()
		: new Set((await every(`/v2/inAppPurchases/${id}/inAppPurchaseLocalizations?limit=50`)).map((localization) => String(localization.attributes?.locale)));
	for (const [locale, name, description] of names(index)) {
		if (held.has(locale)) continue;
		await create('inAppPurchaseLocalizations', { locale, name, description }, { inAppPurchaseV2: related('inAppPurchases', id) });
	}
}

async function makeAvailable(id: string): Promise<void> {
	if (!isDryRun) {
		try {
			await ask('GET', `/v2/inAppPurchases/${id}/inAppPurchaseAvailability`);
			return;
		} catch (failure) {
			if (!(failure instanceof Error && failure.message.includes('answered 404'))) throw failure;
		}
	}
	await create(
		'inAppPurchaseAvailabilities',
		{ availableInNewTerritories: false },
		{
			inAppPurchase: related('inAppPurchases', id),
			availableTerritories: { data: territories.map((territory) => ({ type: 'territories', id: territory })) }
		}
	);
}

async function hasAPrice(id: string): Promise<boolean> {
	try {
		return (await every(`/v1/inAppPurchasePriceSchedules/${id}/manualPrices?limit=1`)).length > 0;
	} catch (failure) {
		if (failure instanceof Error && failure.message.includes('answered 404')) return false;
		throw failure;
	}
}

async function price(id: string, index: number): Promise<string> {
	if (isDryRun) return territories.map((territory) => `${territory} ${priceIn(territory, index)}`).join(', ');
	if (await hasAPrice(id)) return 'already priced';
	const chosen: { territory: Territory; price: number; pointID: string }[] = [];
	for (const territory of territories) {
		const points = await every(`/v2/inAppPurchases/${id}/pricePoints?filter[territory]=${territory}&limit=200`);
		const [stepPrice, pointID] = stepAtMost(new Map(points.map((point) => [Number(point.attributes?.customerPrice), point.id])), priceIn(territory, index));
		chosen.push({ territory, price: stepPrice, pointID });
	}
	await ask('POST', '/v1/inAppPurchasePriceSchedules', {
		data: {
			type: 'inAppPurchasePriceSchedules',
			relationships: {
				inAppPurchase: related('inAppPurchases', id),
				baseTerritory: related('territories', 'KOR'),
				manualPrices: { data: chosen.map((_, position) => ({ type: 'inAppPurchasePrices', id: `\${price-${position}}` })) }
			}
		},
		included: chosen.map((step, position) => ({
			type: 'inAppPurchasePrices',
			id: `\${price-${position}}`,
			attributes: { startDate: null },
			relationships: { inAppPurchasePricePoint: related('inAppPurchasePricePoints', step.pointID) }
		}))
	});
	return chosen.map((step) => `${step.territory} ${step.price}`).join(', ');
}

const appIDOfTheApp = await appID();
const existing = new Map(
	(await every(`/v1/apps/${appIDOfTheApp}/inAppPurchasesV2?limit=200`)).map((product) => [String(product.attributes?.productId), product.id])
);
for (let index = 0; index < creditPackProductIDs.length; index += 1) {
	const { id, isNew } = await pack(appIDOfTheApp, index, existing);
	await describe(id, index);
	await makeAvailable(id);
	console.log(`${creditPackProductIDs[index]}: ${isNew ? 'created' : 'kept'}, ${await price(id, index)}`);
}
