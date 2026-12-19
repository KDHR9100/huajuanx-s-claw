import type { Plugin } from "vite";
import { isLoopback, readBody } from "../lib/http";
import { COOKIE_MAX_AGE, GATE_COOKIE, cookieToken, isGateCookieValid, loadSecret, secretEquals } from "../lib/gate-secret";

/**
 * rana-gate —— 局域网访问门禁（2026-11-29 手机上 LAN 访问页面时主人要求加门）。
 *
 * 背景：vite host:true 监听所有网卡后，同一 WiFi 下的任何设备都能打开页面、
 * 连 /gateway 聊天通道。本插件补上这道门；凭据本体在 server/lib/gate-secret.ts。
 *
 * 规则：
 * - 回环访问（本机 127.0.0.1）自动放行，行为与旧版完全一致；
 * - 局域网访问需持 cookie（rana_gate=<口令>），无 cookie 一律落到登录页 / 401；
 * - 持有效口令 cookie 的请求会被 isLoopback 认作可信设备（口令持有者=机主），
 *   因此手机登录后也能取网关 token、使用 /__rana 全部端点——不只是能看页面；
 * - WebSocket upgrade（/gateway 聊天 + vite HMR）同样验证 cookie：
 *   vite 代理的 upgrade 监听在 post hook 阶段注册，本插件的监听先于它触发，
 *   无凭据的连接在到达代理前直接销毁。
 *
 * 为什么手写而不用 defineRanaPlugin 工厂：工厂按「path → handler」逐路径注册，
 * 本件需要 catch-all 中间件 + upgrade 监听，属工厂文档声明的「保留手写」形状。
 */

/** 登录页（内联单文件，深色贴合站点风格；手机竖屏友好） */
function loginHtml(withError: boolean): string {
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>Rana · 访问验证</title>
<style>
  html,body { height:100dvh; margin:0; display:flex; align-items:center; justify-content:center;
    background:#11141a; color:#e8e6e3; font-family:system-ui,-apple-system,"Segoe UI",sans-serif; }
  .card { width:min(88vw,340px); padding:34px 28px; border-radius:16px;
    background:#1a1e26; border:1px solid #2a3040; box-shadow:0 18px 50px rgba(0,0,0,.45); }
  h1 { margin:0 0 6px; font-size:20px; }
  p { margin:0 0 20px; color:#8a93a6; font-size:13px; line-height:1.6; }
  input { width:100%; box-sizing:border-box; padding:12px 14px; font-size:18px; letter-spacing:.12em;
    border-radius:10px; border:1px solid #2a3040; background:#11141a; color:#e8e6e3; outline:none; }
  input:focus { border-color:#77dd77; }
  button { width:100%; margin-top:14px; padding:12px; font-size:15px; border:0; border-radius:10px;
    background:#77dd77; color:#11141a; font-weight:600; cursor:pointer; }
  .err { color:#e07070; font-size:12.5px; margin-top:12px; text-align:center; }
</style>
</head>
<body>
<form class="card" method="post" action="/__gate">
  <h1>🔒 私人页面</h1>
  <p>这里是 Rana 的专属领地，请出示口令。<br>口令在她的电脑上：rana-web/.gate-secret</p>
  <input name="pw" type="password" inputmode="numeric" autocomplete="current-password" placeholder="访问口令" autofocus>
  <button type="submit">进门</button>
  ${withError ? '<div class="err">口令不对，再想想？</div>' : ""}
</form>
</body>
</html>`;
}

/** 302 跳转 */
function redirect(res: { setHeader: (k: string, v: string) => void; statusCode: number; end: (s?: string) => void }, to: string, cookie?: string): void {
  res.setHeader("location", to);
  if (cookie) res.setHeader("set-cookie", cookie);
  res.statusCode = 302;
  res.end();
}

function createGateMiddleware(secret: string) {
  return async function gate(req: { url?: string; method?: string; headers?: Record<string, unknown>; socket?: { remoteAddress?: string } }, res: { setHeader: (k: string, v: string) => void; statusCode: number; end: (s?: string) => void }, next: () => void) {
    // 1) 本机访问直通：与旧版零差异
    if (isLoopback(req)) return next();

    const url = new URL(req.url ?? "/", "http://internal");
    const path = url.pathname;

    // 2) 门禁自身的登录入口
    if (path === "/__gate") {
      if (req.method === "POST") {
        const body = await readBody(req as Parameters<typeof readBody>[0]);
        const pw = new URLSearchParams(body).get("pw") ?? "";
        if (pw && secretEquals(secret, pw)) {
          const cookie = `${GATE_COOKIE}=${encodeURIComponent(pw)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`;
          return redirect(res, "/", cookie);
        }
        return redirect(res, "/__gate?e=1");
      }
      // GET：已带对 cookie 就直接进，否则给登录页
      if (secretEquals(secret, cookieToken(req))) return redirect(res, "/");
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.statusCode = 200;
      return res.end(loginHtml(url.searchParams.get("e") === "1"));
    }

    // 3) 持有效 cookie 放行
    if (isGateCookieValid(req)) return next();

    // 4) 无凭据：页面导航给登录页，其余（资源/接口探测）一律 401
    const isNav = req.method === "GET" && String(req.headers?.accept ?? "").includes("text/html");
    if (isNav) {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.statusCode = 200;
      return res.end(loginHtml(false));
    }
    res.setHeader("content-type", "application/json");
    res.statusCode = 401;
    return res.end(JSON.stringify({ error: "需要访问口令（先在浏览器打开页面登录）" }));
  };
}

/** WebSocket upgrade 守卫：无凭据的局域网连接在进代理前销毁（vite 代理监听晚于本监听注册） */
function guardUpgrade(secret: string) {
  return (req: { headers?: Record<string, unknown>; socket?: { remoteAddress?: string; write?: (s: string) => boolean; destroy?: () => void } }) => {
    if (isLoopback(req)) return;
    if (secretEquals(secret, cookieToken(req))) return;
    try {
      req.socket?.write?.("HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n");
      req.socket?.destroy?.();
    } catch {
      /* 对端已断开等竞态，忽略 */
    }
  };
}

export function ranaGate(): Plugin {
  const secret = loadSecret();
  const middleware = createGateMiddleware(secret);
  const upgrade = guardUpgrade(secret);
  const attach = (server: {
    middlewares: { use: (fn: unknown) => void };
    httpServer?: { on: (ev: string, cb: (...args: unknown[]) => void) => unknown } | null;
  }) => {
    // catch-all 中间件：configureServer 直接 use 早于 vite 内部（代理/静态）中间件，全量请求先过门
    server.middlewares.use(middleware as never);
    // upgrade 守卫：configureServer 阶段挂监听早于 vite 代理的 post-hook 注册，先于代理校验
    server.httpServer?.on("upgrade", upgrade as never);
    console.log("[gate] 局域网门禁已启用：口令见 rana-web/.gate-secret（本机 127.0.0.1 访问不受影响）");
  };
  const plugin: Plugin = {
    name: "rana-gate",
    configureServer(server) {
      attach(server as unknown as Parameters<typeof attach>[0]);
    },
  };
  plugin.configurePreviewServer = (server) => {
    attach(server as unknown as Parameters<typeof attach>[0]);
  };
  return plugin;
}
