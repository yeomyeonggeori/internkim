import { annualLeaveTypeID } from '$lib/attendance/leave-policy-defaults';
import type { AttendanceLeavePolicy, LeaveAllowedUnit, LeaveBalanceMode, LeaveType } from './admin-types';

export function copyLeaveType(leaveType: LeaveType): LeaveType {
	return { ...leaveType, allowedUnits: [...leaveType.allowedUnits] };
}

export function createLeaveType(sortOrder: number): LeaveType {
	return leaveTypeWithBalanceMode(
		{
			id: '',
			systemKind: '',
			name: '',
			paid: false,
			balanceMode: 'none',
			grantCadence: 'none',
			grantAmountMilliDays: 0,
			expiryMode: 'none',
			carryoverEnabled: false,
			allowedUnits: ['fullDay'],
			includeInSummary: false,
			isActive: true,
			isSystem: false,
			sortOrder
		},
		'none'
	);
}

export function leaveTypeIsValid(leaveType: LeaveType): boolean {
	if (!leaveType.name.trim() || leaveType.allowedUnits.length === 0) return false;
	if (leaveType.grantAmountMilliDays < 0) return false;
	if (
		leaveType.expiryMode === 'monthsAfterGrant' &&
		(!leaveType.expiryMonths || leaveType.expiryMonths < 1)
	) {
		return false;
	}
	return (
		leaveType.carryoverLimitMilliDays === undefined ||
		leaveType.carryoverLimitMilliDays >= 0
	);
}

export function leaveTypeWithBalanceMode(
	leaveType: LeaveType,
	balanceMode: LeaveBalanceMode
): LeaveType {
	if (balanceMode === 'separate' || (balanceMode === 'annual' && leaveType.id === annualLeaveTypeID)) {
		return {
			...leaveType,
			balanceMode,
			grantCadence: leaveType.grantCadence,
			includeInSummary: leaveType.includeInSummary
		};
	}
	return {
		...leaveType,
		balanceMode,
		grantCadence: 'none',
		grantAmountMilliDays: 0,
		expiryMode: 'none',
		expiryMonths: undefined,
		carryoverEnabled: false,
		carryoverLimitMilliDays: undefined,
		includeInSummary: false
	};
}

export function leaveTypeAccrues(leaveType: LeaveType): boolean {
	return leaveType.balanceMode === 'annual' && leaveType.id === annualLeaveTypeID;
}

export function leaveTypeSharesAnnualBalance(leaveType: LeaveType): boolean {
	return leaveType.balanceMode === 'annual' && leaveType.id !== annualLeaveTypeID;
}

export function leaveTypeMustStayActive(leaveType: LeaveType, policy: AttendanceLeavePolicy): boolean {
	if (leaveType.id !== annualLeaveTypeID || !leaveType.isActive) return false;
	if (policy.balanceTrackingMode === 'managed') return true;
	return policy.leaveTypes.some((other) => other.isActive && leaveTypeSharesAnnualBalance(other));
}

export function managedLeaveLacksAnnualGrant(policy: AttendanceLeavePolicy): boolean {
	if (policy.balanceTrackingMode !== 'managed') return false;
	return !policy.leaveTypes.some(
		(leaveType) => leaveType.isActive && leaveTypeAccrues(leaveType) && leaveType.grantCadence !== 'none'
	);
}

export function leaveTypeAsRecorded(leaveType: LeaveType): LeaveType {
	return { ...copyLeaveType(leaveType), includeInSummary: leaveType.isActive && leaveType.includeInSummary };
}

export function sameLeaveExpiry(left: LeaveType, right: LeaveType): boolean {
	return (
		left.expiryMode === right.expiryMode &&
		left.expiryMonths === right.expiryMonths &&
		left.carryoverEnabled === right.carryoverEnabled &&
		left.carryoverLimitMilliDays === right.carryoverLimitMilliDays
	);
}

export function daysFromMilliDays(value: number | undefined): number {
	return (value ?? 0) / 1000;
}

export function optionalDaysFromMilliDays(value: number | undefined): number | null {
	return value === undefined ? null : value / 1000;
}

export function milliDaysFromDays(value: number | null): number {
	return value === null || !Number.isFinite(value) ? 0 : Math.round(value * 1000);
}

export function optionalMilliDaysFromDays(value: number | null): number | undefined {
	return value === null ? undefined : milliDaysFromDays(value);
}

export const leaveAllowedUnits: LeaveAllowedUnit[] = ['fullDay', 'halfDay', 'quarterDay'];

function leaveUnitsThrough(unit: LeaveAllowedUnit): LeaveAllowedUnit[] {
	return leaveAllowedUnits.slice(0, leaveAllowedUnits.indexOf(unit) + 1);
}

export function leaveUnitsWith(
	units: LeaveAllowedUnit[],
	unit: LeaveAllowedUnit,
	offered: boolean
): LeaveAllowedUnit[] {
	if (offered) return leaveUnitsThrough(unit);
	return leaveAllowedUnits.slice(0, leaveAllowedUnits.indexOf(unit)).filter((held) => units.includes(held));
}
