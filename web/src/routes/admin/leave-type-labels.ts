import type { AdminPageText, LeaveAllowedUnit, LeaveBalanceMode, LeaveType } from './admin-types';
import { leaveTypeAccrues } from './attendance-leave-policy-model';

type LeaveText = AdminPageText['attendanceSettings'];

export function leaveUnitLabel(unit: LeaveAllowedUnit, text: LeaveText): string {
	if (unit === 'fullDay') return text.fullDay;
	if (unit === 'halfDay') return text.halfDay;
	return text.quarterDay;
}

export function leaveBalanceLabel(mode: LeaveBalanceMode, text: LeaveText): string {
	if (mode === 'annual') return text.balanceModeAnnual;
	if (mode === 'separate') return `${text.balanceModeSeparate} · ${text.balanceModeUnavailable}`;
	return text.balanceModeNone;
}

export function leaveTypeSummary(leaveType: LeaveType, text: LeaveText): string {
	const payment = leaveType.paid ? text.paid : text.unpaid;
	const units = leaveType.allowedUnits.map((unit) => leaveUnitLabel(unit, text)).join(', ');
	const balance = leaveTypeAccrues(leaveType)
		? text.grantCadenceSummaries[leaveType.grantCadence]
		: leaveBalanceLabel(leaveType.balanceMode, text);
	return [payment, units, balance].filter(Boolean).join(' · ');
}
