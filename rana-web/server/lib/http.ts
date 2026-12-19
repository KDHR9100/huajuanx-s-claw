import { isGateCookieValid } from "./gate-secret";

/** 中间件共用的 HTTP 小工具（原 vite.config.ts 里每插件重复定义，2026-10 抽公共） */
export const json = (
  res: { setHeader: (k: string, v: string) => void; statusCode: number; end: (s: string) => void },
  code: number,
  out: unknown,
) => {
  // 服务端错误留痕（此前全库零服务端日志，后台异步错误无痕可查）；只记时间戳+状态码+错误短语，不打请求体与私密内容
  if (code >= 500) {
    const msg = typeof out === "object" && out !== null && "error" in (out as Record<string, unknown>) ? String((out as Record<string, unknown>).error).slice(0, 120) : "";
    console.error(`[rana-web] ${new Date().toISOString()} HTTP ${code}${msg ? " " + msg : ""}`);
  }
  res.setHeader("content-type", "application/json");
  res.statusCode = code;
  res.end(JSON.stringify(out));
};

export const readBody = (req: { on: (ev: string, cb: (c?: string) => void) => void }) =>
  new Promise<string>((resolve) => {
    let body = "";
    req.on("data", (c?: string) => {
      body += c ?? "";
    });
    req.on("end", () => resolve(body));
  });

/**
 * 写端点来源校验（回环 + 可信内网 IP）。
 * - 本地部署（家里的电脑）：不设环境变量，行为与旧版完全一致（仅 127.0.0.1/::1）。
 * - 云端部署：启动环境注入
 *   · RANA_TRUSTED_IPS=允许的来源设备 IP（家里电脑/手机的 Tailscale IP，逗号分隔——remoteAddress 校验）
 *   · RANA_TRUSTED_ORIGINS=允许的 Origin（服务器自己在 Tailscale 网里的访问地址，如 http://100.69.115.62:5173）
 *     注意 Origin 头是「访问的站点」=服务器地址,与来源设备 IP 是两回事。
 *   第一道门禁是 Tailscale 组网本身,这里做第二道:页面上所有写操作仍要求来源可信。
 */
const TRUSTED_IPS = (process.env.RANA_TRUSTED_IPS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .flatMap((ip) => [ip, `::ffff:${ip}`]);
const TRUSTED_ORIGINS = (process.env.RANA_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const ipLiteral = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const isLoopback = (req: { socket?: { remoteAddress?: string }; headers?: Record<string, unknown> }) => {
  // 门禁口令持有者=机主（2026-11-29）：局域网设备凭有效 rana_gate cookie 视同可信，
  // 使手机登录后能取网关 token / 用 /__rana 端点；无 cookie 走原有回环+可信名单逻辑
  if (isGateCookieValid(req)) return true;
  const ra = req.socket?.remoteAddress ?? "";
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ra) && !TRUSTED_IPS.includes(ra)) return false;
  const origin = String(req.headers?.origin ?? "");
  if (origin) {
    const originOk =
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
      TRUSTED_ORIGINS.some((o) => o.toLowerCase() === origin.replace(/\/+$/, "").toLowerCase()) ||
      TRUSTED_IPS.some((ip) => new RegExp(`^https?:\/\/${ipLiteral(ip.replace(/^::ffff:/, ""))}(:\\d+)?$`, "i").test(origin));
    if (!originOk) return false;
  }
  return true;
};
