#!/usr/bin/env node
// patrol-watchdog.mjs — 巡检看门狗（程序性兜底，零 LLM / 零模型调用）
// 职责单一：读 health-patrol.mjs 写下的 patrol.json，若「更新时间」超过阈值即判定巡检脚本停摆，
// 经 QQ Bot REST 直发主人私聊一条告警。不接 LLM、不读记忆、不调用任何 agent，全程纯程序。
//
// 为什么独立成脚本而不是并进 health-patrol.mjs：
//   兜底的意义是「干活的那个挂了，还有人发现」。若合并，巡检自身停摆时无人报警。
//   原方案由 LLM 心跳（af8f6f0e）每 3h 跑一次 agent turn 承担此兜底、花钱；本脚本零成本替代它。
//
// 触发：cron 每 30 分钟拉起（--command-argv 直跑本文件），也可手动：node patrol-watchdog.mjs [--dry]
//
// 行为：
//   - patrol.json 的 updatedAt 超过 STALE_MS（默认 90 分钟）→ 判定巡检停摆
//   - 08:00–22:59 且距上次告警超过 RE_ALERT_MS（3 小时）→ QQ 私聊直发一条；深夜只记不发
//   - 去重状态写 .health/watchdog-state.json（不碰 patrol.json，那是巡检的地盘）
//   - 退出码恒为 0：异常记在状态文件里，不污染 cron 收据
//   - 鉴权与 openid 运行时从 openclaw.json 读，本文件不含任何密钥/账号标识；
//     发送错误原文只落控制台日志（不进公开仓库的状态文件，避免带出 openid）

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE_DIR = process.env.OPENCLAW_STATE_DIR
  ? path.resolve(process.env.OPENCLAW_STATE_DIR)
  : path.resolve(HERE, "../.openclaw/.openclaw");
const CONFIG_FILE = path.join(STATE_DIR, "openclaw.json");
const PATROL_FILE = path.join(HERE, ".health", "patrol.json");
const WATCHDOG_FILE = path.join(HERE, ".health", "watchdog-state.json");
const STALE_MS = 90 * 60 * 1000; // 巡检超过 90 分钟没更新即判停摆（巡检每 30 分钟一趟，容错 3 趟）
const RE_ALERT_MS = 3 * 60 * 60 * 1000; // 同一停摆 3 小时内不重发
const DRY = process.argv.includes("--dry");

// 读巡检状态（读不到视为「从未更新」→ 停摆；这是最保守的兜底口径）
const readPatrol = () => {
  try {
    const j = JSON.parse(fs.readFileSync(PATROL_FILE, "utf8"));
    return { updatedAt: Number(j.updatedAt) || 0, patrolError: j.patrolError || null };
  } catch {
    return { updatedAt: 0, patrolError: null };
  }
};

const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(WATCHDOG_FILE, "utf8"));
  } catch {
    return { lastAlertAt: 0 };
  }
};

const writeState = (s) => {
  fs.mkdirSync(path.dirname(WATCHDOG_FILE), { recursive: true });
  fs.writeFileSync(WATCHDOG_FILE, JSON.stringify(s, null, 2), "utf8");
};

const fmtAge = (ms) => {
  const h = Math.floor(ms / 3600000);
  return h >= 1 ? `${h} 小时` : `${Math.max(1, Math.round(ms / 60000))} 分钟`;
};

// QQ 私聊直发：token 与消息接口照抄 health-patrol.mjs（同源插件同款）。
// 鉴权与 openid 运行时从 openclaw.json 的 bindings 读，脚本里不写死任何标识。
async function sendQq(content, cfg) {
  const qq = cfg?.channels?.qqbot;
  const owner = (cfg?.bindings ?? []).find(
    (b) => b?.type === "route" && b?.agentId === "main" && b?.match?.channel === "qqbot" && b?.match?.peer?.kind === "direct",
  )?.match?.peer?.id;
  if (!qq?.appId || !qq?.clientSecret || !owner) throw new Error("QQ 配置/主人 openid 不齐，跳过发送");
  const tokenRes = await fetch("https://bots.qq.com/app/getAppAccessToken", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appId: qq.appId, clientSecret: qq.clientSecret }),
  });
  if (!tokenRes.ok) throw new Error(`access_token HTTP ${tokenRes.status}`);
  const { access_token: token } = await tokenRes.json();
  if (!token) throw new Error("access_token 为空");
  const msgRes = await fetch(`https://api.sgroup.qq.com/v2/users/${encodeURIComponent(owner)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `QQBot ${token}` },
    body: JSON.stringify({ content, msg_type: 0, msg_seq: Date.now() % 1000000 }),
  });
  if (!msgRes.ok) throw new Error(`发送 HTTP ${msgRes.status}: ${(await msgRes.text().catch(() => "")).slice(0, 120)}`);
}

const main = async () => {
  const now = Date.now();
  const patrol = readPatrol();
  const staleMs = patrol.updatedAt ? now - patrol.updatedAt : Infinity;
  const isStale = staleMs > STALE_MS;
  const hour = new Date(now).getHours();
  const quiet = hour >= 23 || hour < 8;
  const state = readState();

  let alerted = false;
  let sendError = null;
  const reason = isStale ? "stale" : "ok";

  if (isStale) {
    const due = (state.lastAlertAt ?? 0) < now - RE_ALERT_MS;
    if (!DRY && !quiet && due) {
      try {
        const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
        const detail = patrol.patrolError
          ? `脚本报错：${String(patrol.patrolError).slice(0, 120)}`
          : `状态文件已 ${fmtAge(staleMs)} 没刷新（正常每 30 分钟一趟）`;
        await sendQq(`🩺 巡检看门狗：巡检脚本停摆——${detail}。需人工恢复，本条为程序自动告警（不用回复）。`, cfg);
        state.lastAlertAt = now;
        alerted = true;
      } catch (e) {
        // 错误原文只落控制台（cron 日志），不写进状态文件，避免带出 openid/账号标识
        sendError = e instanceof Error ? e.message : String(e);
      }
    }
  }

  // 状态文件只记事实与节流的必要字段，不记错误原文
  writeState({
    lastAlertAt: state.lastAlertAt ?? 0,
    lastCheckAt: now,
    lastReason: reason,
    ...(alerted ? { lastAlertSentAt: now } : {}),
  });

  console.log(JSON.stringify({
    ok: true, dry: DRY, quiet, stale: isStale,
    staleMs: isStale ? staleMs : 0, alerted, sendError,
  }));
};

main().catch((e) => {
  try {
    writeState({ lastCheckAt: Date.now(), lastReason: "watchdog-error" });
  } catch { /* 状态写不进不影响退出码 */ }
  console.log(JSON.stringify({ ok: false, error: String(e?.message ?? e).slice(0, 300) }));
});
