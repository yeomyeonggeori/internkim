import { describe, expect, test } from 'bun:test';
import { defaultLeavePolicy } from '../../../src/lib/attendance/leave-policy-defaults';
import {
	createLeaveType,
	leaveTypeAsRecorded,
	leaveTypeIsValid,
	leaveTypeMustStayActive,
	leaveTypeWithBalanceMode
} from '../../../src/routes/admin/attendance-leave-policy-model';
import type { AttendanceLeavePolicy, LeaveType } from '../../../src/routes/admin/admin-types';

function annualLeaveType(): LeaveType {
	return {
		id: 'annual',
		systemKind: 'annual',
		name: '연차',
		paid: true,
		balanceMode: 'annual',
		grantCadence: 'annual',
		grantAmountMilliDays: 15000,
		expiryMode: 'fiscalYearEnd',
		carryoverEnabled: false,
		allowedUnits: ['fullDay', 'halfDay', 'quarterDay'],
		includeInSummary: true,
		isActive: true,
		isSystem: true,
		sortOrder: 0
	};
}

describe('attendance leave policy model', () => {
	test('allows administrators to configure annual grant days without a legal floor', () => {
		const leaveType = annualLeaveType();

		expect(leaveTypeIsValid(leaveType)).toBe(true);
		expect(leaveTypeIsValid({ ...leaveType, grantAmountMilliDays: 20000 })).toBe(true);
		expect(leaveTypeIsValid({ ...leaveType, grantAmountMilliDays: 250 })).toBe(true);
	});

	test('clears separate policy fields when using the annual balance', () => {
		const leaveType = {
			...annualLeaveType(),
			id: 'custom-family',
			systemKind: '',
			name: '가족돌봄 휴가',
			balanceMode: 'separate' as const,
			grantCadence: 'annual' as const,
			grantAmountMilliDays: 3000,
			expiryMode: 'monthsAfterGrant' as const,
			expiryMonths: 12,
			carryoverEnabled: true,
			carryoverLimitMilliDays: 1000,
			isSystem: false
		};

		expect(leaveTypeWithBalanceMode(leaveType, 'annual')).toEqual({
			...leaveType,
			balanceMode: 'annual',
			grantCadence: 'none',
			grantAmountMilliDays: 0,
			expiryMode: 'none',
			expiryMonths: undefined,
			carryoverEnabled: false,
			carryoverLimitMilliDays: undefined,
			includeInSummary: false
		});
	});

	test('a new leave type keeps no balance, so the record takes it as written', () => {
		const created = createLeaveType(3);

		expect(created).toEqual(leaveTypeWithBalanceMode(created, 'none'));
		expect(created.includeInSummary).toBe(false);
	});

	test('annual leave can be taken out of use only when nothing counts on it', () => {
		const annual = annualLeaveType();
		const drawsOnAnnual: LeaveType = { ...createLeaveType(1), id: 'custom-family', name: '가족돌봄 휴가', balanceMode: 'annual' };
		const managed: AttendanceLeavePolicy = { ...defaultLeavePolicy(), balanceTrackingMode: 'managed', leaveTypes: [annual] };
		const unlimited: AttendanceLeavePolicy = { ...managed, balanceTrackingMode: 'unlimited' };

		expect(leaveTypeMustStayActive(annual, managed)).toBe(true);
		expect(leaveTypeMustStayActive(annual, unlimited)).toBe(false);
		expect(leaveTypeMustStayActive(annual, { ...unlimited, leaveTypes: [annual, drawsOnAnnual] })).toBe(true);
		expect(leaveTypeMustStayActive(annual, { ...unlimited, leaveTypes: [annual, { ...drawsOnAnnual, isActive: false }] })).toBe(false);
		expect(leaveTypeMustStayActive(drawsOnAnnual, managed)).toBe(false);
	});

	test('a leave type out of use is never counted in the summary', () => {
		const annual = annualLeaveType();

		expect(leaveTypeAsRecorded(annual)).toEqual(annual);
		expect(leaveTypeAsRecorded({ ...annual, isActive: false })).toEqual({ ...annual, isActive: false, includeInSummary: false });
	});
});
