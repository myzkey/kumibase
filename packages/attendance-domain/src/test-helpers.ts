import { CalendarDate, EmployeeId, TenantId, Timestamp, UserId, WorkplaceId } from "@kumibase/platform-domain";

/** テスト用の値 */
export const uuid = (): string => crypto.randomUUID();
export const d = (value: string): CalendarDate => CalendarDate.of(value);
export const t = (seconds: number): Timestamp => Timestamp.of(seconds);
export const tenantId = (): TenantId => TenantId.of(uuid());
export const employeeId = (): EmployeeId => EmployeeId.of(uuid());
export const userId = (): UserId => UserId.of(uuid());
export const workplaceId = (): WorkplaceId => WorkplaceId.of(uuid());
export const H = 3600;
/** 2026-04-01 00:00 JST のエポック秒 */
export const APR1_JST = Date.UTC(2026, 2, 31, 15) / 1000;
