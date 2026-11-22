// pet-console 纯内容用例（2026-11-22 一键启动）：钉住降级页按钮/内置端点判定/启动目标。
// 端点的 fetch/spawn 行为要 mock 网络，不在此测；这里只钉纯字符串与纯函数——import 目标
// 全是模块顶层常量与纯函数，零顶层 I/O，CI 裸机安全（11-15 那笔 CI 四连红的教训在前）。
import { describe, it, expect } from "vitest";
import {
  PET_CONSOLE_FALLBACK_HTML, PET_CONSOLE_LAUNCHER, PET_CONSOLE_HOME, petConsoleIsReserved,
} from "../../server/plugins/pet-console.ts";

describe("petConsoleIsReserved", () => {
  it("只认 __start 与 __status，其余路径一律不拦", () => {
    expect(petConsoleIsReserved("/__start")).toBe(true);
    expect(petConsoleIsReserved("/__status")).toBe(true);
    expect(petConsoleIsReserved("/__status?x=1")).toBe(true); // 带查询串也算
    expect(petConsoleIsReserved("/")).toBe(false);
    expect(petConsoleIsReserved("/config")).toBe(false);
    expect(petConsoleIsReserved("//evil.com")).toBe(false);
  });
});

describe("PET_CONSOLE_FALLBACK_HTML", () => {
  it("降级页带一键启动按钮、轮询脚本与手动兜底提示", () => {
    expect(PET_CONSOLE_FALLBACK_HTML).toContain("一键启动宠物");
    expect(PET_CONSOLE_FALLBACK_HTML).toContain("fetch('__start'");
    expect(PET_CONSOLE_FALLBACK_HTML).toContain("fetch('__status')");
    expect(PET_CONSOLE_FALLBACK_HTML).toContain("location.reload()");
    expect(PET_CONSOLE_FALLBACK_HTML).toContain("start-pet.cmd");
  });
});

describe("启动目标常量", () => {
  it("启动脚本与工作目录都指 RanaPet 本体", () => {
    expect(PET_CONSOLE_LAUNCHER).toBe("K:\\RanaPet\\start-pet.cmd");
    expect(PET_CONSOLE_HOME).toBe("K:\\RanaPet");
  });
});
