#!/usr/bin/env node
/**
 * main-diary.mjs — Rana 复盘日记（QQ 私聊线 · 每晚全盘回顾）
 *
 * 原版 companion-diary.mjs 读的是 rana-rp 会话库（微信 RP 线，2026-11-03 起死亡）。
 * 本脚本同一套机制（纯函数全部复用 diary-core——原名 companion-diary，2026-12-13 改名，机制单一真相源），改读
 * main 主会话（agent:main:main，官方 bot 私聊），写日记的模型走 glm-5.3-flash
 * （bigmodel coding 端点，活通道）。2026-11-26 主人拍板重建。
 *
 * 每晚把当天主人的私密对话全盘读一遍，让 Rana 用第一人称写两段：日记（心情视角，
 * 只写对话里真实发生的事）+ 纪要（客观清单），落盘 workspace-main/memory/diary/。
 *
 * 回补：每班最多补 7 天——从上次写到的日期后一天起（含今天），超长日截断到前 24000 字符。
 * 失败处理：通道挂了当天即失败 → 下一班重试，水位不前进、事件不丢（不加本地兜底，沿用 11-01 拍板）。
 * 触发：openclaw cron 每晚 23:40，或手动 node 运行。
 * 用法：node main-diary.mjs [--dry 只统计不落盘] [--since=YYYY-MM-DD 手动回补起点]
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { STATE_HOME, resolveApiKey } from './lib/rana-config.mjs';
import { cloudChat, makeLog, readNewEvents as coreReadNewEvents } from './lib/memory-bridge-core.mjs';
import {
  beijingDateKey, dayWindowMs, renderFile,
  buildDiaryPrompt, parseDiarySections, computeBackfillDays, buildStubDiary,
} from './diary-core.mjs';

const HOME = STATE_HOME;
const MAIN_AGENT = 'main';
const MAIN_SESSION = 'agent:main:main';
const DIARY_DIR = `${HOME}/workspace-main/memory/diary`;
const PRIV = `${HOME}/private-memory`;
const STATE_FILE = PRIV + '/.main-diary-state.json';
// 通道：glm provider（bigmodel coding 端点）——与主聊天同通道、套餐积分、活通道。
// 失败水位不前进，下一班自动重试（不加本地兜底，沿用 11-01 私密桥拍板）。
let CHANNEL = null;
let log = () => {}; // 默认 no-op 防呆：未初始化时误调用不炸
let OWNER_NAME = '主人';
const CAP_CHARS = 24000; // 超长日截断：每天最多喂给模型 24000 字符
const BACKFILL_MAX = 9;  // 每班最多回补 9 天 [TEMP-BACKFILL-PATCH]

function initRuntime() {
  const CFG = JSON.parse(fs.readFileSync(HOME + '/openclaw.json', 'utf8'));
  const GLM = CFG.models?.providers?.glm || {};
  CHANNEL = {
    url: GLM.baseUrl || 'https://open.bigmodel.cn/api/coding/paas/v4',
    apiKey: resolveApiKey(GLM.apiKey),
    model: 'glm-5.3-flash',
  };
  fs.mkdirSync(DIARY_DIR, { recursive: true });
  log = makeLog(PRIV + '/.main-diary.log');
  // 主人对内称呼外置（identity 文件不入公开仓库；缺文件回退中性称呼，与 memory-bridge 同款）
  const IDENTITY = (() => {
    try { return JSON.parse(fs.readFileSync(new URL('./memory-bridge.identity.json', import.meta.url), 'utf8')); } catch { return {}; }
  })();
  OWNER_NAME = IDENTITY.realName || '主人';
}

const SYS = '任务：写 Rana 的私人复盘日记。禁止复述本任务，禁止扮演对话角色，用 Rana 第一人称写。';

/* ---------- 落盘路径与读取（main 主会话专用） ---------- */
const diaryFilePath = (day) => `${DIARY_DIR}/${day}.md`;

function readDayEvents(sinceMs) {
  return coreReadNewEvents({
    home: HOME, agentId: MAIN_AGENT, sinceMs, capChars: CAP_CHARS,
    sessionFilter: (key) => key === MAIN_SESSION, // 只读主会话：cron/心跳/画像等自动化会话不进日记
    cleanText: (t) => t.replace(/<think>[\s\S]*?<\/think>/g, '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图]')
      .replace(/\[Chat history (begins|ends)\]/g, '')
      .trim(),
    present: (text, role) => {
      // 跳过 JSON 状态块回显与纯系统标记行（重置/新会话标记不滤会把空日误判成有对话，卡住回补链）
      if (/^\s*[{[]/.test(text) || text.includes('inbound_meta') || /^\s*✅?\s*(Session reset|New session started)\.?\s*$/.test(text)) return null;
      return { text, speaker: role === 'user' ? OWNER_NAME : 'Rana' };
    },
  });
}

/* ---------- main ---------- */
async function main() {
  initRuntime();
  const loadState = () => {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; }
  };
  const saveState = (s) => {
    fs.mkdirSync(PRIV, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
  };
  let state = loadState();
  const today = beijingDateKey(new Date(Date.now() - 86400e3)); // [TEMP-BACKFILL-PATCH] 回补终点止于昨天
  const dry = process.argv.includes('--dry');
  const sinceArg = process.argv.find((a) => a.startsWith('--since='));
  const since = sinceArg ? sinceArg.slice('--since='.length) : '';
  const days = computeBackfillDays(since || state.lastDiaryDate, today, BACKFILL_MAX);
  log(`待写: ${days.join(', ') || '(无)'} (state.lastDiaryDate=${state.lastDiaryDate || '无'})${dry ? ' [dry 只统计]' : ''}`);

  let written = 0;
  let stubbed = 0;
  for (const day of days) {
    const [sMs, eMs] = dayWindowMs(day);
    // core 只给 >sinceMs 的开区间，日终点在这里排他截断
    const evts = readDayEvents(sMs).filter((e) => e.ts < eMs);
    if (dry) {
      log(`[dry] ${day}: ${evts.length} 行对话`);
      for (const e of evts.slice(0, 3)) log(`[dry]   ${e.line}`);
      continue;
    }
    if (!evts.length) {
      fs.writeFileSync(diaryFilePath(day), renderFile(day, buildStubDiary(day), ''));
      state = { ...state, lastDiaryDate: day };
      saveState(state);
      stubbed++;
      log(`${day}: 无对话 → 留白 stub 已写`);
      continue;
    }
    try {
      // ⚠️ cloudChat 第 6 参是 timeoutMs、第 7 参才是 maxTokens（与 chat 刻意不同）
      // maxTokens 必须 ≥8000：glm-5.3-flash 思考段独占 completion 预算（12-06 实测 3000 时
      // reasoning 吃掉 2799/3000 → finish=length 正文全空，日志表现为「模型输出全空」；
      // 8000 时思考 5947 + 正文 638 字 finish=stop 正常成稿）。
      const raw = await cloudChat(CHANNEL.url, CHANNEL.apiKey, CHANNEL.model, SYS, buildDiaryPrompt(evts.map((e) => e.line).join('\n')), 180000, 8000);
      const { diary, memo } = parseDiarySections(raw);
      if (!diary && !memo) {
        log(`${day}: 模型输出全空 (will retry next run)`);
        break; // 水位不推进，下一班重试
      }
      fs.writeFileSync(diaryFilePath(day), renderFile(day, diary, memo));
      state = { ...state, lastDiaryDate: day };
      saveState(state);
      written++;
      log(`${day}: 日记 ${diary.length} 字 + 纪要 ${memo ? memo.split('\n').length : 0} 行 → 已写`);
    } catch (e) {
      log(`${day}: FAILED (will retry next run): ${e.message}`);
      break; // 水位不前进、事件不丢，下一班重试（不加本地兜底）
    }
  }
  log(`done: diary=${written}, stub=${stubbed}, lastDiaryDate=${state.lastDiaryDate || '无'}`);
}

const isMain = process.argv[1] && import.meta.url.toLowerCase() === pathToFileURL(process.argv[1]).href.toLowerCase();
if (isMain) await main();
