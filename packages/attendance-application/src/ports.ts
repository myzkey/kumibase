import type {
  FlexPeriodConditionsRepository,
  WorkProtectionRepository,
  AbsenceRepository,
  AgreementConditionsRepository,
  AttendanceAssignmentRepository,
  AttendanceRequestRepository,
  CalendarOverrideRepository,
  ClosingPeriodRepository,
  HolidayCalendarRepository,
  LeaveGrantRepository,
  LeaveUsageRepository,
  OvertimeAgreementRepository,
  OvertimeFindingRepository,
  PunchEventRepository,
  ShiftAssignmentRepository,
  WorkRuleRepository,
  WorkSystemRepository,
} from "@kumibase/attendance-domain";
import type { UnitOfWork } from "@kumibase/platform-application";

/** 共通基盤と勤怠の変更・監査記録を同じ作業単位で確定する。DB の型を外に出さない。 */
export interface AttendanceUnitOfWork extends UnitOfWork {
  readonly workSystems: WorkSystemRepository;
  readonly attendanceAssignments: AttendanceAssignmentRepository;
  readonly workRules: WorkRuleRepository;
  readonly holidayCalendars: HolidayCalendarRepository;
  readonly calendarOverrides: CalendarOverrideRepository;
  readonly shifts: ShiftAssignmentRepository;
  readonly punches: PunchEventRepository;
  readonly requests: AttendanceRequestRepository;
  readonly workProtections: WorkProtectionRepository;
  readonly flexPeriodConditions: FlexPeriodConditionsRepository;
  readonly absences: AbsenceRepository;
  readonly leaveGrants: LeaveGrantRepository;
  readonly leaveUsages: LeaveUsageRepository;
  readonly closingPeriods: ClosingPeriodRepository;
  readonly overtimeAgreements: OvertimeAgreementRepository;
  readonly agreementConditions: AgreementConditionsRepository;
  readonly overtimeFindings: OvertimeFindingRepository;
  commit(): Promise<void>;
}

export interface AttendanceUnitOfWorkFactory {
  begin(): AttendanceUnitOfWork;
}

export type { CivilTime } from "@kumibase/platform-application";
