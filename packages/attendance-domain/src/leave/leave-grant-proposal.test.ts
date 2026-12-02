import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import {
  AttendanceRatio,
  LeaveGrantClass,
  LeaveGrantId,
  LeaveGrantMethod,
  Reason,
  RequestStatus,
} from "../shared/values.ts";
import { d, employeeId, t, tenantId, userId, uuid } from "../test-helpers.ts";
import {
  LeaveEligibilityReview,
  LeaveGrantPlan,
  LeaveGrantProposal,
  LeaveGrantProposalId,
} from "./leave-grant-proposal.ts";
const rules = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;
const plans = () =>
  LeaveGrantPlan.schedule({
    hireDate: d("2026-04-01"),
    until: d("2027-10-01"),
    method: LeaveGrantMethod.hireDate(),
    grantClass: LeaveGrantClass.of("full"),
    rules,
  });
const proposal = () =>
  LeaveGrantProposal.propose({
    id: LeaveGrantProposalId.of(uuid()),
    tenantId: tenantId(),
    employeeId: employeeId(),
    grantId: LeaveGrantId.of(uuid()),
    plan: plans()[0]!,
    proposedBy: userId(),
    now: t(1),
  });
const review = () =>
  LeaveEligibilityReview.of({
    attendance: AttendanceRatio.of(90, 100),
    eligible: true,
    reason: null,
    rules,
    on: d("2026-10-01"),
  });
describe("有給の付与予定と承認", () => {
  it("入社日・基準日方式・比例区分の予定を法域の計算から作る", () => {
    expect(plans().map((p) => [p.date.value, p.days.value, p.expiresOn.value])).toEqual([
      ["2026-10-01", 10, "2028-10-01"],
      ["2027-10-01", 11, "2029-10-01"],
    ]);
    const p = LeaveGrantPlan.schedule({
      hireDate: d("2026-04-01"),
      until: d("2027-04-01"),
      method: LeaveGrantMethod.fixedDate("04-01"),
      grantClass: LeaveGrantClass.of("days2"),
      rules,
    });
    expect(p.map((v) => [v.date.value, v.days.value])).toEqual([
      ["2026-10-01", 3],
      ["2027-04-01", 4],
    ]);
  });
  it("承認前・付与日前・期限切れは付与せず、承認した予定から一度だけ発行する", () => {
    const p = proposal();
    expect(() => p.issue(d("2026-10-01"), t(3))).toThrow(/leave_proposal_not_approved/);
    p.decide(review(), userId(), t(2));
    expect(() => p.issue(d("2026-09-30"), t(3))).toThrow(/leave_grant_not_due/);
    expect(() => p.issue(d("2028-10-01"), t(3))).toThrow(/leave_grant_expired/);
    const grant = p.issue(d("2026-10-01"), t(3));
    expect(grant.id.equals(p.state.grantId)).toBe(true);
    expect(grant.source.value).toBe("proposal");
    expect(grant.days.value).toBe(10);
    expect(grant.attendance?.rate).toBe(0.9);
    expect(() => p.issue(d("2026-10-01"), t(4))).toThrow(/leave_proposal_already_issued/);
    expect(p.pullEvents().map((e) => e.type.value)).toEqual([
      "leave_proposal.propose",
      "leave_proposal.approve",
      "leave_proposal.issue",
    ]);
  });
  it("自己承認と二重判断を禁止し、却下した予定は発行しない", () => {
    const p = proposal();
    expect(() => p.decide(review(), p.state.proposedBy, t(2))).toThrow(/self_approval/);
    p.decide(
      LeaveEligibilityReview.of({
        attendance: AttendanceRatio.of(70, 100),
        eligible: false,
        reason: Reason.of("要件未充足"),
        rules,
        on: p.plan.date,
      }),
      userId(),
      t(2),
    );
    expect(() => p.issue(p.plan.date, t(3))).toThrow(/leave_proposal_not_approved/);
    expect(() => p.decide(review(), userId(), t(3))).toThrow(/leave_proposal_already_decided/);
  });
  it("算定不能・基準未満を適格とする人の判断には理由を必要とする", () => {
    for (const attendance of [null, AttendanceRatio.of(0, 0), AttendanceRatio.of(79, 100)]) {
      expect(() =>
        LeaveEligibilityReview.of({ attendance, eligible: true, reason: null, rules, on: d("2026-10-01") }),
      ).toThrow(/eligibility_review_reason_required/);
      expect(
        LeaveEligibilityReview.of({
          attendance,
          eligible: true,
          reason: Reason.of("算定期間の取扱いを再確認"),
          rules,
          on: d("2026-10-01"),
        }).eligible,
      ).toBe(true);
    }
  });
  it("復元でも自己承認・状態不整合・不正な時系列を拒否する", () => {
    const p = proposal();
    expect(() => LeaveGrantProposal.reconstitute({ ...p.state, status: RequestStatus.of("approved") })).toThrow(
      /invalid_leave_proposal_state/,
    );
    p.decide(review(), userId(), t(2));
    expect(() => LeaveGrantProposal.reconstitute({ ...p.state, decidedBy: p.state.proposedBy })).toThrow(
      /invalid_leave_proposal_state/,
    );
    expect(() => LeaveGrantProposal.reconstitute({ ...p.state, issuedAt: t(1) })).toThrow(
      /invalid_leave_proposal_time/,
    );
    const otherDate = LeaveEligibilityReview.of({
      attendance: AttendanceRatio.of(90, 100),
      eligible: true,
      reason: null,
      rules,
      on: d("2027-10-01"),
    });
    expect(() => LeaveGrantProposal.reconstitute({ ...p.state, review: otherDate })).toThrow(
      /invalid_leave_proposal_state/,
    );
    expect(LeaveGrantProposal.reconstitute(p.state).pullEvents()).toEqual([]);
  });
});
