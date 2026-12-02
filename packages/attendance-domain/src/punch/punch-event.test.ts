import { type EmployeeId, Timestamp, ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_LIMITS,
  AttendanceRequestId,
  IpAddress,
  PunchEventId,
  PunchKind,
  PunchSource,
} from "../shared/values.ts";
import { APR1_JST, employeeId, H, tenantId, uuid } from "../test-helpers.ts";
import { PunchEvent, PunchLog } from "./punch-event.ts";

const tid = tenantId();
const at = (hours: number) => Timestamp.of(APR1_JST + hours * H);

function punch(emp: EmployeeId, kind: string, hours: number) {
  return PunchEvent.record({
    id: PunchEventId.of(uuid()),
    tenantId: tid,
    employeeId: emp,
    kind: PunchKind.of(kind),
    occurredAt: at(hours),
    recordedAt: at(hours),
    source: PunchSource.of("web"),
    evidence: { ip: IpAddress.of("192.0.2.1"), userAgent: null, location: null },
  });
}
const request = () => AttendanceRequestId.of(uuid());

describe("打刻", () => {
  it("未来の時刻は打てない(端末の時計のずれだけ許す)。本人の打刻で correction は使えない", () => {
    const base = {
      id: PunchEventId.of(uuid()),
      tenantId: tid,
      employeeId: employeeId(),
      kind: PunchKind.of("clock_in"),
      recordedAt: at(9),
    };
    const skew = ATTENDANCE_LIMITS.punchClockSkewSeconds;
    expect(() =>
      PunchEvent.record({ ...base, occurredAt: at(9).plusSeconds(skew), source: PunchSource.of("mobile") }),
    ).not.toThrow();
    expect(() =>
      PunchEvent.record({ ...base, occurredAt: at(9).plusSeconds(skew + 1), source: PunchSource.of("mobile") }),
    ).toThrow(ValidationError);
    expect(() => PunchEvent.record({ ...base, occurredAt: at(9), source: PunchSource.of("correction") })).toThrow(
      ValidationError,
    );
  });

  it("修正・取消しは行を追加して表し、有効な打刻は置き換え・取消しを反映した時刻の順になる", () => {
    const emp = employeeId();
    const inn = punch(emp, "clock_in", 9);
    const out = punch(emp, "clock_out", 18);
    const extra = punch(emp, "break_start", 12);
    const fix = PunchEvent.correct({
      id: PunchEventId.of(uuid()),
      target: out,
      tenantId: tid,
      employeeId: emp,
      kind: PunchKind.of("clock_out"),
      occurredAt: at(19),
      recordedAt: at(30),
      requestId: request(),
    });
    const voiding = PunchEvent.void({
      id: PunchEventId.of(uuid()),
      target: extra,
      recordedAt: at(30),
      requestId: request(),
    });
    const missing = PunchEvent.correct({
      id: PunchEventId.of(uuid()),
      target: null,
      tenantId: tid,
      employeeId: emp,
      kind: PunchKind.of("break_end"),
      occurredAt: at(13),
      recordedAt: at(30),
      requestId: request(),
    });
    const log = PunchLog.of(emp, [out, fix, inn, extra, voiding, missing]);
    expect(log.current().map((e) => [e.kind.value, e.occurredAt.value])).toEqual([
      ["clock_in", at(9).value],
      ["break_end", at(13).value],
      ["clock_out", at(19).value],
    ]);
    expect(log.toEngine()).toHaveLength(3);
    // 置き換えられた打刻・取消しの行は、修正の対象にできない
    expect(() => log.requireCurrent(out.id)).toThrow(ValidationError);
    expect(() => log.requireCurrent(voiding.id)).toThrow(ValidationError);
    expect(log.requireCurrent(fix.id).id.equals(fix.id)).toBe(true);
  });

  it("他の人の打刻は修正できず、取消しの行は取り消せない", () => {
    const a = punch(employeeId(), "clock_in", 9);
    expect(() =>
      PunchEvent.correct({
        id: PunchEventId.of(uuid()),
        target: a,
        tenantId: tid,
        employeeId: employeeId(),
        kind: PunchKind.of("clock_in"),
        occurredAt: at(8),
        recordedAt: at(30),
        requestId: request(),
      }),
    ).toThrow(ValidationError);
    const v = PunchEvent.void({ id: PunchEventId.of(uuid()), target: a, recordedAt: at(30), requestId: request() });
    expect(() =>
      PunchEvent.void({ id: PunchEventId.of(uuid()), target: v, recordedAt: at(31), requestId: request() }),
    ).toThrow(ValidationError);
  });

  it("1つの打刻を2つの行が置き換えている・他人の行が混じっている記録は、データの誤りとして拒否する", () => {
    const emp = employeeId();
    const a = punch(emp, "clock_in", 9);
    const fix = (hours: number) =>
      PunchEvent.correct({
        id: PunchEventId.of(uuid()),
        target: a,
        tenantId: tid,
        employeeId: emp,
        kind: PunchKind.of("clock_in"),
        occurredAt: at(hours),
        recordedAt: at(30),
        requestId: request(),
      });
    expect(() => PunchLog.of(emp, [a, fix(8), fix(10)])).toThrow(ValidationError);
    expect(() => PunchLog.of(emp, [a, punch(employeeId(), "clock_in", 9)])).toThrow(ValidationError);
  });

  it("読み込んだ行の組み合わせ(経路と申請・取消しと対象)を確かめる", () => {
    const a = punch(employeeId(), "clock_in", 9);
    const props = {
      id: PunchEventId.of(uuid()),
      tenantId: tid,
      employeeId: a.employeeId,
      kind: a.kind,
      occurredAt: a.occurredAt,
      recordedAt: a.recordedAt,
      evidence: a.evidence,
    };
    expect(() =>
      PunchEvent.reconstitute({
        ...props,
        source: PunchSource.of("correction"),
        supersedesId: a.id,
        voided: false,
        requestId: null,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      PunchEvent.reconstitute({
        ...props,
        source: PunchSource.of("correction"),
        supersedesId: null,
        voided: true,
        requestId: request(),
      }),
    ).toThrow(ValidationError);
    expect(() =>
      PunchEvent.reconstitute({
        ...props,
        source: PunchSource.of("web"),
        supersedesId: a.id,
        voided: false,
        requestId: null,
      }),
    ).toThrow(ValidationError);
  });
});
