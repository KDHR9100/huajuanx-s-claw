import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 局域网门禁凭据（2026-11-29 抽出为共享模块）。
 *
 * 消费方有两个：
 * - server/plugins/gate.ts：catch-all 门 + WS upgrade 守卫；
 * - server/lib/http.ts 的 isLoopback：持有有效口令 cookie 的请求视为可信设备
 *   （口令持有者=机主，故可取网关 token、用 /__rana 全部端点）。
 *
 * 口令存 rana-web 根目录 .gate-secret（缺失时自动生成 8 位十六进制随机值）。
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const SECRET_FILE = join(HERE, "..", "..", ".gate-secret");
export const GATE_COOKIE = "rana_gate";
const COOKIE_MAX_AGE = 30 * 24 * 3600; // 30 天免重输
export { COOKIE_MAX_AGE };

/** 读口令；文件缺失时生成并落盘（首次启动自动配好，之后稳定不变） */
export function loadSecret(): string {
  if (existsSync(SECRET_FILE)) {
    const s = readFileSync(SECRET_FILE, "utf-8").trim();
    if (s) return s;
  }
  const s = randomBytes(4).toString("hex"); // 8 位十六进制，手机上好输
  writeFileSync(SECRET_FILE, s, "utf-8");
  console.log(`[gate] 已生成局域网访问口令：${s}（存于 .gate-secret，手机首次访问时输入）`);
  return s;
}

/** 口令比对：先哈希对齐长度再 timingSafeEqual，不泄漏长度差信息 */
export function secretEquals(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** 从 Cookie 头里取门禁 cookie 值（无则空串） */
export function cookieToken(req: { headers?: Record<string, unknown> }): string {
  const raw = String(req.headers?.cookie ?? "");
  const m = raw.match(new RegExp(`(?:^|;\\s*)${GATE_COOKIE}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : "";
}

/** 请求是否携带有效门禁凭据（gate 与 isLoopback 共用的"机主判定"） */
export function isGateCookieValid(req: { headers?: Record<string, unknown> }): boolean {
  const t = cookieToken(req);
  return t !== "" && secretEquals(loadSecret(), t);
}
