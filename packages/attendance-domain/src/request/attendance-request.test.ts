import { ForbiddenError, Timestamp, ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_LIMITS,
  ApprovalSteps,
  AttendanceRequestId,
  Comment,
  Decision,
  LeaveHours,
  LeaveUnit,
  PunchEventId,
  PunchKind,
  Reason,
  RequestStatus,
} from "../shared/values.ts";
import { d, employeeId, t, tenantId, userId, uuid } from "../test-helpers.ts";
import { AttendanceRequest, RequestPayload } from "./attendance-request.ts";

const requester = userId();
const submit = (steps = 2) =>
  AttendanceRequest.submit({
    id: AttendanceRequestId.of(uuid()),
    tenantId: tenantId(),
    employeeId: employeeId(),
    requestedBy: requester,
    payload: RequestPayload.breakWaiver(d("2026-04-01")),
    reason: Reason.of("休憩を取れなかったため"),
    requiredSteps: ApprovalSteps.of(steps),
    now: t(1),
  });

describe("申請", () => {
  it("段を1つずつ進み、最後の段の承認で承認済みになる", () => {
    const r = submit(2);
    expect(r.currentStep).toBe(1);
    r.approve({ by: userId(), comment: null, now: t(2) });
    expect(r.status.value).toBe("pending");
    expect(r.currentStep).toBe(2);
    r.approve({ by: userId(), comment: Comment.of("確認しました"), now: t(3) });
    expect(r.isApproved).toBe(true);
    expect(r.currentStep).toBeNull();
    expect(r.pullEvents().map((e) => e.type.value)).toEqual([
      "request.submit",
      "request.decide",
      "request.decide",
      "request.approve",
    ]);
  });

  it("どの段でも却下すれば却下。承認待ちでなければ判断も取下げもできない", () => {
    const r = submit(3);
    r.approve({ by: userId(), comment: null, now: t(2) });
    r.reject({ by: userId(), comment: Comment.of("時刻が合いません"), now: t(3) });
    expect(r.status.value).toBe("rejected");
    expect(() => r.approve({ by: userId(), comment: null, now: t(4) })).toThrow(ValidationError);
    expect(() => r.withdraw({ by: requester, now: t(4) })).toThrow(ValidationError);
  });

  it("申請した人は承認できず、同じ人が2つの段を承認できない", () => {
    const r = submit(2);
    expect(() => r.approve({ by: requester, comment: null, now: t(2) })).toThrow(ForbiddenError);
    const approver = userId();
    r.approve({ by: approver, comment: null, now: t(2) });
    expect(() => r.approve({ by: approver, comment: null, now: t(3) })).toThrow(ForbiddenError);
  });

  it("取り下げられるのは申請した人だけ", () => {
    const r = submit();
    expect(() => r.withdraw({ by: userId(), now: t(2) })).toThrow(ForbiddenError);
    r.withdraw({ by: requester, now: t(2) });
    expect(r.status.value).toBe("withdrawn");
  });

  it("申請の内容: 打刻の修正は 1〜上限件で同じ打刻を2回指せない。時間単位の有給だけが時間数を持つ", () => {
    const item = (target: string | null, at: number | null) => ({
      target: target === null ? null : PunchEventId.of(target),
      kind: PunchKind.of("clock_in"),
      at: at === null ? null : Timestamp.of(at),
    });
    const same = uuid();
    expect(() => RequestPayload.punchCorrection(d("2026-04-01"), [])).toThrow(ValidationError);
    expect(() => RequestPayload.punchCorrection(d("2026-04-01"), [item(null, null)])).toThrow(ValidationError);
    expect(() => RequestPayload.punchCorrection(d("2026-04-01"), [item(same, 1), item(same, null)])).toThrow(
      ValidationError,
    );
    const max = ATTENDANCE_LIMITS.correctionsPerRequest.max;
    expect(
      RequestPayload.punchCorrection(
        d("2026-04-01"),
        Array.from({ length: max }, () => item(null, 1)),
      ).corrections,
    ).toHaveLength(max);
    expect(() =>
      RequestPayload.punchCorrection(
        d("2026-04-01"),
        Array.from({ length: max + 1 }, () => item(null, 1)),
      ),
    ).toThrow(ValidationError);
    expect(RequestPayload.leave(d("2026-04-01"), LeaveUnit.of("hours"), LeaveHours.of(2)).leave?.hours?.value).toBe(2);
    expect(() => RequestPayload.leave(d("2026-04-01"), LeaveUnit.of("hours"), null)).toThrow(ValidationError);
    expect(() => RequestPayload.leave(d("2026-04-01"), LeaveUnit.of("day"), LeaveHours.of(2))).toThrow(ValidationError);
  });

  it("状態と承認の記録が合わない行は、読み込みの時点で拒否する", () => {
    const r = submit(2);
    const base = {
      id: r.id,
      tenantId: r.tenantId,
      employeeId: r.employeeId,
      requestedBy: r.requestedBy,
      payload: r.payload,
      reason: r.reason,
      requiredSteps: r.requiredSteps,
      version: r.version,
      createdAt: r.createdAt,
      updatedAt: t(2),
    };
    const decision = (step: number, kind: string) => ({
      step,
      decidedBy: userId(),
      decision: Decision.of(kind),
      comment: null,
      decidedAt: t(2),
    });
    const s = (v: string) => RequestStatus.of(v);
    const self = { ...decision(1, "approve"), decidedBy: r.requestedBy };
    expect(() => AttendanceRequest.reconstitute({ ...base, status: s("pending"), decisions: [self] })).toThrow(
      /invalid_request_state/,
    );
    const first = decision(1, "approve");
    expect(() =>
      AttendanceRequest.reconstitute({ ...base, status: s("approved"), decisions: [first, { ...first, step: 2 }] }),
    ).toThrow(/invalid_request_state/);

    // 承認済みなのに1段しか承認していない
    expect(() =>
      AttendanceRequest.reconstitute({ ...base, status: s("approved"), decisions: [decision(1, "approve")] }),
    ).toThrow(ValidationError);
    // 却下なのに却下の記録が無い
    expect(() =>
      AttendanceRequest.reconstitute({ ...base, status: s("rejected"), decisions: [decision(1, "approve")] }),
    ).toThrow(ValidationError);
    // 段の番号が飛んでいる
    expect(() =>
      AttendanceRequest.reconstitute({ ...base, status: s("pending"), decisions: [decision(2, "approve")] }),
    ).toThrow(ValidationError);
    expect(
      AttendanceRequest.reconstitute({
        ...base,
        status: s("approved"),
        decisions: [decision(1, "approve"), decision(2, "approve")],
      }).isApproved,
    ).toBe(true);
  });
});
