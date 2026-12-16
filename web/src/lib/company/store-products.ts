import { creditTopUpAmounts } from './credit-top-up-amounts';

export const storeAppID = 'ai.intern.kim';

export const mostSeatsTheAppSells = 50;

export const mostSeatsGooglePlaySells = 37;

const seatSubscriptionPrefix = `${storeAppID}.seats.`;

export const creditPackProductIDs = creditTopUpAmounts.krw.map((won) => `${storeAppID}.credits.${won}`);

export function seatSubscriptionProductID(seats: number): string {
	return `${seatSubscriptionPrefix}${seats}`;
}

export function seatsOfProduct(productID: string): number | null {
	if (!productID.startsWith(seatSubscriptionPrefix)) return null;
	const seatsText = productID.slice(seatSubscriptionPrefix.length);
	if (!/^[1-9][0-9]*$/.test(seatsText)) return null;
	const seats = Number(seatsText);
	return seats <= mostSeatsTheAppSells ? seats : null;
}
