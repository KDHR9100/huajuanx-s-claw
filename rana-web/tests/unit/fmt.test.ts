// src/lib/fmt.ts 黄金值测试（2026-11-06 日期工具收拢后的行为锚）。
// 钉的是「与原手抄版一致」的语义：M/D 不补 0、时分补 0、相对时间天数向下取整。
import { describe, it, expect } from "vitest";
import {
  pad2, fmtDayTime, fmtDayTimeOr, fmtIsoTime, fmtHm, fmtHmOr,
  fmtSmartTime, fmtAgo, dateStr, todayStr, addDays, fmtDateYMD,
  monthCells, weekCells,
} from "../../src/lib/fmt";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe("pad2 / fmtDayTime / fmtDayTimeOr", () => {
  it("补零与 M/D HH:MM 主格式", () => {
    expect(pad2(3)).toBe("03");
    expect(fmtDayTime(at(2026, 11, 6, 9, 5))).toBe("11/6 09:05");
    expect(fmtDayTimeOr(undefined)).toBe("—");
    expect(fmtDayTimeOr(0)).toBe("—");
    expect(fmtDayTimeOr(at(2026, 1, 2, 8, 5))).toBe("1/2 08:05");
  });
});

describe("fmtIsoTime / fmtHm / fmtHmOr / fmtSmartTime", () => {
  it("ISO 串、HH:MM、守卫与今天分支", () => {
    expect(fmtIsoTime(undefined)).toBe("");
    expect(fmtIsoTime("not-a-date")).toBe("");
    expect(fmtIsoTime(new Date(2026, 10, 6, 9, 5).toISOString())).toContain("11/6 09:05");
    expect(fmtHm(at(2026, 11, 6, 9, 5))).toBe("09:05");
    expect(fmtHmOr(0)).toBe("");
    expect(fmtHmOr(undefined, "—")).toBe("—");
    const now = Date.now();
    expect(fmtSmartTime(now)).toBe(fmtHm(now));
    expect(fmtSmartTime(undefined)).toBe("");
  });
});

describe("fmtAgo", () => {
  it("分钟/小时/天三段，天数向下取整", () => {
    const now = Date.now();
    expect(fmtAgo(now - 5 * 60000)).toBe("5 分钟前");
    expect(fmtAgo(now - 90 * 60000)).toBe("2 小时前");
    expect(fmtAgo(now - 2 * 86400000)).toBe("2 天前");
    expect(fmtAgo(0)).toBe("");
    expect(fmtAgo(undefined, "没用过")).toBe("没用过");
  });
});

describe("dateStr / todayStr / addDays / fmtDateYMD", () => {
  it("补零日期、跨月平移与不补零变体", () => {
    expect(dateStr(new Date(2026, 10, 6))).toBe("2026-11-06");
    expect(addDays("2026-11-30", 7)).toBe("2026-12-07");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(todayStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fmtDateYMD(at(2026, 11, 6))).toBe("2026-11-6");
  });
});

describe("monthCells / weekCells（日历页与课表页共用的格子）", () => {
  const dow = (ds: string) => new Date(ds + "T00:00:00").getDay();
  const dates = (cells: Array<{ date: string }>) => cells.map((c) => c.date);

  it("月历：周一开头、固定 42 格，前后月补位不算本月", () => {
    const dec = monthCells(2026, 12); // 12-01 是周二 → 前面补 1 格
    expect(dec).toHaveLength(42);
    expect(dec[0].date).toBe("2026-11-30");
    expect(dec[41].date).toBe("2027-01-10");
    expect(dec.filter((c) => c.inMonth)).toHaveLength(31);
    const jun = monthCells(2026, 6); // 6-01 恰是周一 → 不补位
    expect(jun[0].date).toBe("2026-06-01");
    expect(jun.filter((c) => c.inMonth)).toHaveLength(30);
    expect(monthCells(2024, 2).filter((c) => c.inMonth)).toHaveLength(29);
    expect(monthCells(2026, 2).filter((c) => c.inMonth)).toHaveLength(28);
  });

  it("月历：任何年月都从周一起、周日止", () => {
    for (let y = 2000; y <= 2030; y++) {
      for (let m = 1; m <= 12; m++) {
        const cells = monthCells(y, m);
        expect(dow(cells[0].date)).toBe(1);
        expect(dow(cells[41].date)).toBe(0);
      }
    }
  });

  it("周历：所在周的周一到周日，跨年也对", () => {
    expect(dates(weekCells("2026-12-13"))).toEqual([
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13",
    ]);
    expect(dates(weekCells("2026-12-14"))[0]).toBe("2026-12-14");
    expect(dates(weekCells("2027-01-01"))).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(weekCells("2026-12-13").every((c) => c.inMonth)).toBe(true);
  });
});
