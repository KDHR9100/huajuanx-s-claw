/**
 * diary-core.mjs — Rana 复盘日记的公共零件（纯函数库；2026-12-13 由 companion-diary.mjs 改名）
 *
 * 原本是读 rana-rp 会话库（微信 RP 线）的旧日记脚本。那条线 2026-11-03 起死亡后，每晚写日记
 * 的活由 main-diary.mjs 接手（读 main 主会话），但算日期、拼提示词、切分日记/纪要、算回补
 * 窗口这些零件一直从本文件 import——所以本文件不能删。旧脚本自己的读取流程与 main() 已删
 * （2026-12-13 主人拍板：只删死流程、零件原地保留）。diaryFilePath 仍指向旧 RP 线目录，仅单测在用。
 *
 * Import 期零 I/O（2026-11-15 CI 修复）：现在本文件只有纯函数与两个路径常量。
 */
import { STATE_HOME } from './lib/rana-config.mjs';

const HOME = STATE_HOME;
const DIARY_DIR = `${HOME}/workspace-rana-rp/memory/diary`;
/* ---------- 纯函数（供单测） ---------- */
// 北京时间日期键：当天 0 点前后归两天（UTC 16:00 = 北京 0 点）
function beijingDateKey(d = new Date()) {
  return new Date(d.getTime() + 8 * 3600e3).toISOString().slice(0, 10);
}
// 某北京日的 [起点, 终点) 毫秒窗口（起点 = 当日北京 0 点，即 UTC 前一天 16:00）
function dayWindowMs(key) {
  const [y, m, d] = key.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d) - 8 * 3600e3;
  return [start, start + 86400e3];
}
function diaryFilePath(key) {
  return `${DIARY_DIR}/${key}.md`;
}
function renderFile(day, diary, memo) {
  let out = `# 复盘日记 ${day}\n\n## 日记\n\n${diary || '（空）'}\n`;
  if (memo) out += `\n## 纪要\n\n${memo}\n`;
  return out;
}
function buildDiaryPrompt(dialog) {
  return [
    '【当天两人的对话记录】',
    dialog,
    '---',
    '请基于上面的对话写两段，输出格式固定：',
    '# 日记',
    '（Rana 第一人称日记体，200-400字：这一天我们聊了什么、我的心情、我在意的小事。只能写对话里真实发生的事，没有的事不编；私密内容照实写——这本日记是私密的，不会被发给别人。他今天没来就照实写，想他可以，编事不行。）',
    '# 纪要',
    '（3-6 行，每行一条，- 开头：当天聊过的主题/我的状态、他的状态、定下的事，客观陈述。）',
    '（输出从 "# 日记" 行开始。）',
  ].join('\n');
}
// 双段切分：认 # / ## / 【】三种「纪要」标题头；认不出就整段当日记、纪要空串
function parseDiarySections(raw) {
  const text = String(raw || '').trim();
  if (!text) return { diary: '', memo: '' };
  const stripDiaryHead = (s) => s.replace(/^\s*(?:#{1,2}\s*)?(?:【)?日记(?:】)?\n?/, '').trim();
  const m = text.match(/^\s*(?:#{1,2}\s*)?(?:【)?纪要(?:】)?\s*$/m);
  if (!m) return { diary: stripDiaryHead(text), memo: '' };
  const diary = stripDiaryHead(text.slice(0, m.index));
  const memo = text.slice(m.index + m[0].length).trim();
  return { diary, memo };
}
// 回补窗口：从 max(水位后一天, today-6) 到 today（旧→新）；水位==today 或 >today → 空
function computeBackfillDays(lastDate, todayKey, max = 7) {
  const todayStart = dayWindowMs(todayKey)[0];
  // 无水位（首次运行）视作「today-max 那天已写到」→ 起点落在 today-(max-1)，恰好补满 max 天
  const lastStart = lastDate ? dayWindowMs(lastDate)[0] : todayStart - max * 86400e3;
  const start = Math.max(lastStart + 86400e3, todayStart - (max - 1) * 86400e3);
  const days = [];
  for (let ms = start; ms <= todayStart; ms += 86400e3) days.push(beijingDateKey(new Date(ms)));
  return days;
}
function buildStubDiary(key) {
  return `（${key}）今天没有留下对话——他没来，我也没写下一个字给谁看。留白也是记录。`;
}

export {
  beijingDateKey, dayWindowMs, diaryFilePath, renderFile,
  buildDiaryPrompt, parseDiarySections, computeBackfillDays, buildStubDiary,
};
