import { spawn } from "node:child_process";
import { json } from "../lib/http";
import { defineRanaPlugin } from "../lib/rana-plugin";

/**
 * 桌宠设置页同源代理：宠物 HTTP 服务(127.0.0.1:47690) 的转发层，宠物没跑时优雅降级+一键启动。
 * 「🐾 桌宠」页签用 iframe 嵌 /__rana/pet-console/，浏览器视角全程同源（免跨域），这里把请求
 * 原样转发给本机 RanaPet：
 * - GET  任意路径：设置页本体 / 静态资源 / 只读接口；
 * - POST 任意路径：设置页的保存动作（body 先收完再转发，限 200KB，超限 413）。
 * 宠物没跑（连接拒绝 / 超时）时不往浏览器甩硬错误：
 * - GET 设置页本体 → 返回内联的「没在跑」提示页（200），iframe 里直接可见，页内带一键启动按钮；
 * - 其余 → JSON {ok:false, running:false, reason}，交由调用方自行降级。
 * 内置端点（不转发，本插件自己答）：
 * - GET  /__status：探测 47690/health，回 {ok:true, running:布尔}（前端轮询用）；
 * - POST /__start：已在跑就不重复启动（already:true）；没跑就照 qq-sidecar startSnowLuma 的
 *   写法拉起 K:\RanaPet\start-pet.cmd（cmd.exe /c + detached + windowsHide，不弹黑框、
 *   不挂 vite 进程树下），回 {ok:true, starting:true}。
 * 安全：目标硬编码 127.0.0.1:47690（不接受用户指定 host）；剩余路径防 SSRF/开放代理——
 * 只许以 / 开头且不含 //、@、反斜杠，非法直接 400；启动命令是写死的本地脚本，无用户输入。
 * 回环守卫由 defineRanaPlugin 工厂统一做（非本机来源到不了这里），不重复。
 */

// 以下常量放模块顶层（纯字符串，无 I/O），单测直接 import 钉住内容
export const PET_CONSOLE_BASE = "http://127.0.0.1:47690";
export const PET_CONSOLE_LAUNCHER = "K:\\RanaPet\\start-pet.cmd";
export const PET_CONSOLE_HOME = "K:\\RanaPet";

/** 内置端点路径判定（纯函数，单测钉住）：/__start 与 /__status 走本插件，其余全转发 */
export function petConsoleIsReserved(rest: string): boolean {
  const p = rest.split("?")[0] ?? "";
  return p === "/__start" || p === "/__status";
}

// 宠物没跑时给 iframe 的降级页（200 状态）：提示 + 一键启动按钮 + 起来后自动刷新
export const PET_CONSOLE_FALLBACK_HTML =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>RanaPet 设置</title></head>' +
  '<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:#15151b;color:#c9d1c9;font:14px/1.7 system-ui,sans-serif">' +
  '<div style="text-align:center"><div style="font-size:42px">🐾</div>' +
  '<p style="margin:14px 0 0">宠物程序没在跑</p>' +
  '<button id="start-btn" style="margin-top:16px;padding:10px 28px;font-size:15px;cursor:pointer;background:#2ea043;color:#fff;border:0;border-radius:8px">一键启动宠物</button>' +
  '<p id="start-tip" style="margin:10px 0 0;color:#8b949e;font-size:12px"></p>' +
  '<p style="margin:14px 0 0;color:#8b949e;font-size:12px">按钮不好使的话，双击 <code>K:\\RanaPet\\start-pet.cmd</code> 后刷新</p>' +
  "</div>" +
  "<script>" +
  "(function(){" +
  "var btn=document.getElementById('start-btn'),tip=document.getElementById('start-tip');" +
  "if(!btn) return;" +
  "btn.addEventListener('click',function(){" +
  "btn.disabled=true;tip.textContent='启动中，宠物窗口冒出来会自动进入设置页…';" +
  "fetch('__start',{method:'POST'}).then(function(r){return r.json();}).then(function(j){" +
  "if(j&&j.running){location.reload();return;}" +
  "var tries=0;" +
  "var timer=setInterval(function(){tries++;" +
  "fetch('__status').then(function(r){return r.json();}).then(function(j){" +
  "if(j&&j.running){clearInterval(timer);location.reload();}" +
  "if(tries>30){clearInterval(timer);btn.disabled=false;tip.textContent='30 秒还没起来：看看进程在不在，或再点一次';}" +
  "}).catch(function(){});" +
  "},1000);" +
  "}).catch(function(){btn.disabled=false;tip.textContent='启动指令没发出去，再点一次试试';});" +
  "});" +
  "})();" +
  "</script></body></html>";

export function ranaPetConsoleMiddleware() {
  const MAX_BODY = 200 * 1024; // POST body 上限：设置保存用不了这么大，挡手滑/恶意大包

  const handler = (
    req: {
      method?: string;
      url?: string;
      headers?: Record<string, unknown>;
      on: (ev: string, cb: (c?: string) => void) => void;
    },
    res: { setHeader: (k: string, v: string) => void; statusCode: number; end: (s: string | Buffer) => void },
  ) => {
    // connect 前缀挂载会把 /__rana/pet-console 剥掉，req.url 即剩余路径（含查询串）
    let rest = req.url || "/";
    if (!rest.startsWith("/")) rest = "/" + rest; // 归一化：保证以 / 开头
    if (rest.includes("//") || rest.includes("@") || rest.includes("\\")) {
      // 防 SSRF/开放代理：路径里不许有协议相对、userinfo、反斜杠绕法
      json(res, 400, { ok: false, error: "非法路径" });
      return;
    }

    const method = (req.method ?? "GET").toUpperCase();
    const ct = String(req.headers?.["content-type"] ?? "");

    // POST 先把 body 收完再转发（chunk 收集写法照抄 avatar.ts；超限即失败，resolve/reject 只认先到的）
    const collectBody = () =>
      new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let done = false;
        req.on("data", (c?: string) => {
          if (done) return;
          size += c?.length ?? 0;
          if (size > MAX_BODY) {
            done = true;
            reject(new Error("body too large"));
            return;
          }
          chunks.push(Buffer.from(c ?? "", "binary"));
        });
        req.on("end", () => {
          if (!done) {
            done = true;
            resolve(Buffer.concat(chunks));
          }
        });
      });

    void (async () => {
      // 内置端点（不转发，本插件自己答）：/__status 探活、/__start 一键启动
      if (petConsoleIsReserved(rest)) {
        // GET /__status：探 47690/health（2 秒超时），通=在跑；任何异常都算没跑（前端轮询用）
        if (method === "GET" && rest.split("?")[0] === "/__status") {
          try {
            await fetch(PET_CONSOLE_BASE + "/health", { signal: AbortSignal.timeout(2000) });
            json(res, 200, { ok: true, running: true });
          } catch {
            json(res, 200, { ok: true, running: false });
          }
          return;
        }
        // POST /__start：已在跑就不重复启动；没跑就拉启动脚本（写法照 qq-sidecar 的 startSnowLuma）
        if (method === "POST" && rest === "/__start") {
          try {
            await fetch(PET_CONSOLE_BASE + "/health", { signal: AbortSignal.timeout(2000) });
            json(res, 200, { ok: true, running: true, already: true });
            return;
          } catch {
            // 没在跑，往下拉起
          }
          const child = spawn("cmd.exe", ["/c", PET_CONSOLE_LAUNCHER], {
            cwd: PET_CONSOLE_HOME,
            detached: true,
            windowsHide: true,
            stdio: "ignore",
          });
          child.unref();
          json(res, 200, { ok: true, starting: true });
          return;
        }
        // 内置路径但方法对不上（如 GET /__start）：不特判，落回下面的转发
      }
      let body: Buffer | undefined;
      if (method === "POST") {
        try {
          body = await collectBody();
        } catch {
          json(res, 413, { ok: false, error: "请求体太大（限 200KB）" });
          return;
        }
      }
      try {
        // 只透传 Content-Type（设置页的表单/JSON 都靠它，其余头部不外带）；10 秒超时防挂死
        const r = await fetch(PET_CONSOLE_BASE + rest, {
          method,
          headers: ct ? { "content-type": ct } : undefined,
          body,
          signal: AbortSignal.timeout(10000),
        });
        // 上游响应原样透传：状态码 + content-type + body 逐字节回给浏览器
        const buf = Buffer.from(await r.arrayBuffer());
        res.setHeader("content-type", r.headers.get("content-type") ?? "application/octet-stream");
        res.statusCode = r.status;
        res.end(buf);
      } catch {
        // 宠物没跑（ECONNREFUSED / 超时）：优雅降级
        if (method === "GET" && rest.split("?")[0] === "/") {
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.statusCode = 200;
          res.end(PET_CONSOLE_FALLBACK_HTML);
          return;
        }
        json(res, 502, { ok: false, running: false, reason: "宠物程序没在跑（RanaPet 未启动或刚重启）" });
      }
    })();
  };

  return defineRanaPlugin({
    name: "rana-pet-console",
    routes: { "/__rana/pet-console": handler },
  });
}
