import type { CompanyBoxes, ConnectedBox } from './box';

export function boxesTheCompanySwitchesTo(boxes: Pick<CompanyBoxes, 'boxes' | 'move' | 'takeOver'>): string[] {
	if (boxes.move) return [boxes.move.toBox];
	if (!boxes.takeOver.isAutomatic || !boxes.boxes.some(isLapsedService)) return [];
	return boxes.boxes.filter(isReadyStandby).map((box) => box.publicKey);
}

function isLapsedService(box: ConnectedBox): boolean {
	return box.role === 'service' && box.holdsCompanyKey && !box.isReady;
}

function isReadyStandby(box: ConnectedBox): boolean {
	return box.role === 'standby' && box.holdsCompanyKey && box.isReady;
}
