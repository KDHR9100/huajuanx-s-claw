// Rui RP 上下文准备与快照（纯函数 + 文件读写，无顶层 I/O，便于单测）
// 私有真源：STATE_HOME/rui-rp/config.json、STATE_HOME/rui-rp/sessions.json。
// 角色卡正文与文件内容只在运行时读取，不写入公开仓库；接口只在本机回环中间件暴露。
import fs from "node:fs";
import path from "node:path";

export interface RuiFixedFileConfig {
  id: string;
  label?: string;
  file: string;
}

export interface RuiFoldersConfig {
  /** 角色卡文件夹（自动扫描其中的 .md，一张卡一个文件；文件名即 id） */
  roleCards?: string;
  /** 固定基础上下文文件夹（自动扫描其中的 .md，每局全部注入） */
  fixed?: string;
  /** 可选资料文件夹（自动扫描其中的 .md，作为「资料」组勾选） */
  docs?: string;
}

export interface RuiConfig {
  version?: number;
  agentId?: string;
  defaultModel?: string;
  fixedFiles?: RuiFixedFileConfig[];
  rulesFile?: string;
  folders?: RuiFoldersConfig;
  roleCardDir?: string;
  roleCards?: Array<{ id: string; label?: string; file: string }>;
  qqDefaultRoleCard?: string;
  contextRoot?: string;
  docsFiles?: string[];
  docsGlobs?: string[];
  memoryFiles?: string[];
  memoryGlobs?: string[];
  defaultFiles?: string[];
  skillDirs?: string[];
  defaultSkills?: string[];
  safeTools?: Array<{ id: string; label?: string; description?: string }>;
  defaultTools?: string[];
  limits?: { itemMaxChars?: number; totalMaxChars?: number };
}

export interface RuiFixedItem {
  id: string;
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
}

export interface RuiRoleCardItem {
  id: string;
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
}

export interface RuiFileItem {
  id: string;
  group: "docs" | "memory";
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
  default: boolean;
}

export interface RuiSkillItem {
  id: string;
  name: string;
  label: string;
  description: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
  default: boolean;
}

export interface RuiToolItem {
  id: string;
  label: string;
  description: string;
  tok: number;
  default: boolean;
}

export interface RuiModelItem {
  id: string;
  label: string;
  name: string;
  provider: string;
  contextWindow?: number;
  default: boolean;
}

export interface RuiOptions {
  agentId: string;
  defaultModel: string;
  limits: { itemMaxChars: number; totalMaxChars: number };
  fixed: RuiFixedItem[];
  roleCards: RuiRoleCardItem[];
  files: RuiFileItem[];
  skills: RuiSkillItem[];
  tools: RuiToolItem[];
  models: RuiModelItem[];
  defaults: {
    roleCardId: string;
    fileIds: string[];
    skillIds: string[];
    toolIds: string[];
    model: string;
  };
}

export interface RuiSelection {
  roleCardId: string;
  fileIds: string[];
  skillIds: string[];
  toolIds: string[];
  model: string;
}

export interface RuiSummaryItem {
  id: string;
  label: string;
  source?: string;
  group?: "docs" | "memory";
  tok: number;
  description?: string;
}

export interface RuiSummary {
  roleCard: { id: string; label: string; source: string; tok: number } | null;
  fixed: RuiSummaryItem[];
  files: RuiSummaryItem[];
  skills: RuiSummaryItem[];
  tools: RuiSummaryItem[];
  totalTok: number;
  estimated: true;
  note: string;
}

export interface RuiSnapshot {
  version: 1;
  sessionKey: string;
  createdAt: string;
  source: "prepared" | "default";
  agentId: string;
  model: string;
  fixed: RuiFixedItem[];
  roleCard: RuiRoleCardItem | null;
  files: RuiFileItem[];
  skills: RuiSkillItem[];
  tools: RuiToolItem[];
  summary: RuiSummary;
}

export interface RuiSessionStore {
  version: number;
  sessions: Record<string, RuiSnapshot>;
}

const SUMMARY_NOTE = "按字符数 / 4 粗估，工具按固定估算；不含工具 schema 细节与聊天历史";

const asStringArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim()) : [];

export const roughTokens = (text: string): number => (text ? Math.ceil(text.length / 4) : 0);

export function truncateText(text: string, maxChars: number): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0 || text.length <= maxChars) return text;
  const notice = `\n\n[已按上下文上限截取，原文 ${text.length} 字符]`;
  if (maxChars <= notice.length) return text.slice(0, maxChars);
  return text.slice(0, maxChars - notice.length) + notice;
}

export function ruiPaths(stateHome: string) {
  const dir = path.join(stateHome, "rui-rp");
  return {
    dir,
    config: path.join(dir, "config.json"),
    sessions: path.join(dir, "sessions.json"),
  };
}

export function readRuiConfig(stateHome: string): RuiConfig {
  const file = ruiPaths(stateHome).config;
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as RuiConfig;
  if (!raw || typeof raw !== "object") throw new Error("Rui RP 配置格式不正确");
  return raw;
}

/** 限根读取：绝对路径与 .. 越界一律拒绝 */
function resolveUnder(root: string, rel: string): string | null {
  if (!rel || typeof rel !== "string") return null;
  const base = path.resolve(root);
  const target = path.resolve(base, rel);
  if (target !== base && !target.startsWith(base + path.sep)) return null;
  return target;
}

function readTextUnder(root: string, rel: string, maxChars = 0): string {
  const file = resolveUnder(root, rel);
  if (!file) return "";
  try {
    const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    return maxChars > 0 ? truncateText(text, maxChars) : text;
  } catch {
    return "";
  }
}

function posixRel(rel: string): string {
  return rel.split(path.sep).join("/");
}

/** 目录即导入的默认文件夹（相对状态目录）；配置可用 folders.* 覆盖 */
export const DEFAULT_RUI_FOLDERS = {
  roleCards: "workspace-rui-rp/cards",
  fixed: "workspace-rui-rp/fixed",
  docs: "workspace-rui-rp/docs",
} as const;

/** 取首个一级标题作为展示名；没有标题时退回文件名 */
function markdownTitle(text: string, fallback: string): string {
  for (const line of text.split(/\r?\n/)) {
    const m = /^#\s+(.+)$/.exec(line.trim());
    if (m) {
      const title = m[1].replace(/[*_`]/g, "").trim().slice(0, 80);
      if (title) return title;
    }
  }
  return fallback;
}

interface MarkdownDoc {
  fileName: string;
  stem: string;
  title: string;
  content: string;
}

/** 扫描文件夹顶层的 .md（忽略 README.md、点开头与下划线开头的草稿/占位文件）；不做递归 */
function listMarkdownDocsUnder(stateHome: string, relDir: string): MarkdownDoc[] {
  const dir = resolveUnder(stateHome, relDir);
  if (!dir) return [];
  let names: string[];
  try {
    names = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isFile() && /\.md$/i.test(d.name))
      .map((d) => d.name)
      .filter((n) => !/^readme\.md$/i.test(n) && !n.startsWith(".") && !n.startsWith("_"))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
  const out: MarkdownDoc[] = [];
  for (const fileName of names) {
    try {
      const content = fs.readFileSync(path.join(dir, fileName), "utf8").replace(/^\uFEFF/, "");
      if (!content.trim()) continue;
      const stem = fileName.replace(/\.md$/i, "");
      out.push({ fileName, stem, title: markdownTitle(content, stem), content });
    } catch {
      /* 单文件读失败跳过 */
    }
  }
  return out;
}

function expandGlob(root: string, pattern: string): string[] {
  const m = /^([^/]+)\/\*\.md$/.exec(pattern.trim());
  if (!m) return [];
  const dir = resolveUnder(root, m[1]);
  if (!dir) return [];
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith(".md"))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => `${m[1]}/${name}`);
  } catch {
    return [];
  }
}

function fileLabel(id: string): string {
  const base = id.split("/").pop() ?? id;
  const noExt = base.replace(/\.md$/i, "");
  if (id === "USER.md") return "用户资料（USER.md）";
  if (id === "MEMORY.md") return "长期记忆（MEMORY.md）";
  if (id.startsWith("projects/")) return `项目资料 · ${noExt}`;
  if (id.startsWith("memory/")) return `记忆 · ${noExt}`;
  return noExt;
}

function fileGroup(id: string): "docs" | "memory" {
  return id === "MEMORY.md" || id.startsWith("memory/") ? "memory" : "docs";
}

function skillDescription(content: string): string {
  const line = content.match(/^description:\s*(.+)$/m)?.[1] ?? "";
  return line.trim().replace(/^["']|["']$/g, "").slice(0, 180);
}

function listSkillDirsUnder(stateHome: string, rel: string): Array<{ name: string; dir: string; source: string }> {
  const dir = resolveUnder(stateHome, rel);
  if (!dir) return [];
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => ({ name: d.name, dir: path.join(dir, d.name), source: `${posixRel(rel)}/${d.name}/SKILL.md` }))
      .filter((x) => fs.existsSync(path.join(x.dir, "SKILL.md")))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function readOpenclawModels(openclawCfg: unknown, defaultModel: string): RuiModelItem[] {
  const cfg = openclawCfg as { models?: { providers?: Record<string, { models?: Array<Record<string, unknown>> }> } } | undefined;
  const out: RuiModelItem[] = [];
  const seen = new Set<string>();
  for (const [providerId, provider] of Object.entries(cfg?.models?.providers ?? {})) {
    for (const m of provider?.models ?? []) {
      const bare = String(m?.id ?? "").trim();
      if (!bare) continue;
      const id = `${providerId}/${bare}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        label: String(m?.name ?? bare),
        name: String(m?.name ?? bare),
        provider: providerId,
        ...(typeof m?.contextWindow === "number" ? { contextWindow: m.contextWindow as number } : {}),
        default: id === defaultModel,
      });
    }
  }
  if (!seen.has(defaultModel)) {
    const provider = defaultModel.includes("/") ? defaultModel.slice(0, defaultModel.indexOf("/")) : "";
    out.unshift({
      id: defaultModel,
      label: defaultModel.split("/").pop() ?? defaultModel,
      name: defaultModel.split("/").pop() ?? defaultModel,
      provider,
      default: true,
    });
  }
  return out.sort((a, b) => Number(b.default) - Number(a.default));
}

export function buildRuiOptions(stateHome: string, openclawCfg?: unknown): RuiOptions {
  const cfg = readRuiConfig(stateHome);
  const itemMax = Number(cfg.limits?.itemMaxChars) > 0 ? Number(cfg.limits?.itemMaxChars) : 40000;
  const totalMax = Number(cfg.limits?.totalMaxChars) > 0 ? Number(cfg.limits?.totalMaxChars) : 160000;
  const defaultModel = String(cfg.defaultModel || "").trim();
  if (!defaultModel) throw new Error("Rui RP 配置缺少 defaultModel");

  const folders = {
    roleCards: String(cfg.folders?.roleCards || DEFAULT_RUI_FOLDERS.roleCards),
    fixed: String(cfg.folders?.fixed || DEFAULT_RUI_FOLDERS.fixed),
    docs: String(cfg.folders?.docs || DEFAULT_RUI_FOLDERS.docs),
  };

  const fixed: RuiFixedItem[] = [];
  const seenFixed = new Set<string>();
  const pushFixed = (id: string, label: string, source: string, content: string) => {
    if (!content.trim() || seenFixed.has(source)) return;
    seenFixed.add(source);
    fixed.push({ id, label, source, content, chars: content.length, tok: roughTokens(content) });
  };
  const fixedDefs = Array.isArray(cfg.fixedFiles) && cfg.fixedFiles.length > 0
    ? cfg.fixedFiles
    : cfg.rulesFile
      ? [{ id: "rules", label: "固定基础规则", file: cfg.rulesFile }]
      : [];
  for (const f of fixedDefs) {
    const source = posixRel(String(f?.file ?? ""));
    pushFixed(String(f.id || f.file), String(f.label || f.id || "固定基础"), source, readTextUnder(stateHome, String(f?.file ?? "")));
  }
  for (const doc of listMarkdownDocsUnder(stateHome, folders.fixed)) {
    pushFixed(doc.stem, doc.title, posixRel(`${folders.fixed}/${doc.fileName}`), doc.content);
  }

  const roleCards: RuiRoleCardItem[] = [];
  const seenRole = new Set<string>();
  const pushRole = (id: string, label: string, source: string, raw: string) => {
    if (!id || !raw.trim() || seenRole.has(id)) return;
    seenRole.add(id);
    const content = truncateText(raw, itemMax);
    roleCards.push({ id, label, source, content, chars: content.length, tok: roughTokens(content) });
  };
  const roleCardDir = String(cfg.roleCardDir || "workspace/personal");
  for (const rc of cfg.roleCards ?? []) {
    if (!rc?.id || !rc?.file) continue;
    pushRole(String(rc.id), String(rc.label || rc.id), posixRel(`${roleCardDir}/${rc.file}`), readTextUnder(stateHome, `${roleCardDir}/${rc.file}`));
  }
  for (const doc of listMarkdownDocsUnder(stateHome, folders.roleCards)) {
    pushRole(doc.stem, doc.title, posixRel(`${folders.roleCards}/${doc.fileName}`), doc.content);
  }

  const rootRel = String(cfg.contextRoot || "workspace-main");
  const root = path.join(stateHome, rootRel);
  const fileIds: string[] = [];
  for (const id of [...(cfg.docsFiles ?? []), ...(cfg.memoryFiles ?? [])]) {
    if (!fileIds.includes(id)) fileIds.push(id);
  }
  for (const pattern of [...(cfg.docsGlobs ?? []), ...(cfg.memoryGlobs ?? [])]) {
    for (const id of expandGlob(root, pattern)) if (!fileIds.includes(id)) fileIds.push(id);
  }
  const defaultFiles = new Set(asStringArray(cfg.defaultFiles));
  const files: RuiFileItem[] = [];
  for (const id of fileIds) {
    const raw = readTextUnder(root, id);
    if (!raw.trim()) continue;
    const content = truncateText(raw, itemMax);
    files.push({
      id,
      group: fileGroup(id),
      label: fileLabel(id),
      source: posixRel(`${rootRel}/${id}`),
      content,
      chars: content.length,
      tok: roughTokens(content),
      default: defaultFiles.has(id),
    });
  }
  // 目录即导入：workspace-rui-rp/docs/*.md 自动作为「资料」组候选（默认不勾选）
  for (const doc of listMarkdownDocsUnder(stateHome, folders.docs)) {
    const id = `rui-docs/${doc.stem}`;
    if (files.some((f) => f.id === id)) continue;
    const content = truncateText(doc.content, itemMax);
    files.push({
      id,
      group: "docs",
      // 资料文件标题带原文件名，避免首个标题（如 Operating Policy）让人认不出是哪个文件
      label: doc.title && doc.title !== doc.stem ? `${doc.title}（${doc.fileName}）` : doc.fileName,
      source: posixRel(`${folders.docs}/${doc.fileName}`),
      content,
      chars: content.length,
      tok: roughTokens(content),
      default: defaultFiles.has(id),
    });
  }
  // 默认勾选置顶；手工放进 workspace-rui-rp/docs 的资料紧跟其后，便于在长列表里找到
  const fileRank = (f: RuiFileItem) => (f.default ? 0 : f.id.startsWith("rui-docs/") ? 1 : 2);
  files.sort((a, b) => fileRank(a) - fileRank(b) || a.group.localeCompare(b.group) || a.id.localeCompare(b.id));

  const defaultSkills = new Set(asStringArray(cfg.defaultSkills));
  const skills: RuiSkillItem[] = [];
  const seenSkill = new Set<string>();
  for (const rel of cfg.skillDirs ?? []) {
    for (const entry of listSkillDirsUnder(stateHome, rel)) {
      if (seenSkill.has(entry.name)) continue;
      seenSkill.add(entry.name);
      let raw = "";
      try {
        raw = fs.readFileSync(path.join(entry.dir, "SKILL.md"), "utf8").replace(/^\uFEFF/, "");
      } catch {
        continue;
      }
      if (!raw.trim()) continue;
      const content = truncateText(raw, itemMax);
      skills.push({
        id: entry.name,
        name: entry.name,
        label: entry.name,
        description: skillDescription(raw),
        source: entry.source,
        content,
        chars: content.length,
        tok: roughTokens(content),
        default: defaultSkills.has(entry.name),
      });
    }
  }
  skills.sort((a, b) => Number(b.default) - Number(a.default) || a.name.localeCompare(b.name));

  const defaultTools = new Set(asStringArray(cfg.defaultTools));
  const tools: RuiToolItem[] = [];
  for (const t of cfg.safeTools ?? []) {
    if (!t?.id) continue;
    const description = String(t.description || "");
    const label = String(t.label || t.id);
    tools.push({
      id: t.id,
      label,
      description,
      // 工具 schema 占用的粗估：按说明长度 + 固定壳开销
      tok: Math.ceil((description.length + label.length) / 4) + 150,
      default: defaultTools.has(t.id),
    });
  }

  const validRoleIds = new Set(roleCards.map((r) => r.id));
  const defaultRoleCard = [String(cfg.qqDefaultRoleCard || ""), ...roleCards.map((r) => r.id)].find((id) => validRoleIds.has(id)) ?? "";
  const models = readOpenclawModels(openclawCfg, defaultModel);
  const modelIds = new Set(models.map((m) => m.id));
  const model = modelIds.has(defaultModel) ? defaultModel : models[0]?.id ?? defaultModel;
  return {
    agentId: String(cfg.agentId || "rui-rp"),
    defaultModel: model,
    limits: { itemMaxChars: itemMax, totalMaxChars: totalMax },
    fixed,
    roleCards,
    files,
    skills,
    tools,
    models,
    defaults: {
      roleCardId: defaultRoleCard,
      fileIds: files.filter((f) => f.default).map((f) => f.id),
      skillIds: skills.filter((s) => s.default).map((s) => s.id),
      toolIds: tools.filter((t) => t.default).map((t) => t.id),
      model,
    },
  };
}

/** 校验准备页提交的选择；任何不存在的 id 都拒绝，防止未授权内容混入快照 */
export function normalizeRuiSelection(options: RuiOptions, raw: unknown): RuiSelection {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const roleCardId = typeof obj.roleCardId === "string" ? obj.roleCardId : "";
  if (!roleCardId) throw new Error("请先选择本局角色卡（选定后本局不可取消）");
  if (!options.roleCards.some((r) => r.id === roleCardId)) throw new Error("本局角色卡不存在或不可用");
  const subset = (label: string, ids: string[], valid: Set<string>): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (!valid.has(id)) throw new Error(`${label}不存在：${id}`);
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };
  const fileIds = subset("文件上下文", asStringArray(obj.fileIds), new Set(options.files.map((f) => f.id)));
  const skillIds = subset("本地技能", asStringArray(obj.skillIds), new Set(options.skills.map((s) => s.id)));
  const toolIds = subset("工具", asStringArray(obj.toolIds), new Set(options.tools.map((t) => t.id)));
  const model = typeof obj.model === "string" && obj.model.trim() ? obj.model.trim() : options.defaultModel;
  if (!options.models.some((m) => m.id === model)) throw new Error("所选模型不在可用模型列表中");
  return { roleCardId, fileIds, skillIds, toolIds, model };
}

function fitBudget<T extends { content: string; chars: number; tok: number }>(items: T[], budget: number): T[] {
  let left = budget;
  const out: T[] = [];
  for (const item of items) {
    if (left <= 0) break;
    const next = { ...item };
    if (next.content.length > left) {
      next.content = truncateText(next.content, left);
      next.chars = next.content.length;
      next.tok = roughTokens(next.content);
    }
    left -= next.content.length;
    out.push(next);
  }
  return out;
}

export function defaultRuiSelection(options: RuiOptions): RuiSelection {
  const roleCardId = options.roleCards.some((r) => r.id === options.defaults.roleCardId)
    ? options.defaults.roleCardId
    : options.roleCards[0]?.id ?? "";
  return normalizeRuiSelection(options, {
    roleCardId,
    fileIds: options.defaults.fileIds,
    skillIds: options.defaults.skillIds,
    toolIds: options.defaults.toolIds,
    model: options.defaults.model,
  });
}

export function buildRuiSnapshot(options: RuiOptions, selectionInput: RuiSelection, sessionKey: string, source: RuiSnapshot["source"] = "prepared"): RuiSnapshot {
  const selection = normalizeRuiSelection(options, selectionInput);
  const fixed = options.fixed.map((f) => ({ ...f }));
  const roleCard = options.roleCards.find((r) => r.id === selection.roleCardId) ?? null;
  if (!roleCard) throw new Error("本局角色卡不存在或不可用");
  const pickedFiles = selection.fileIds
    .map((id) => options.files.find((f) => f.id === id))
    .filter((f): f is RuiFileItem => Boolean(f))
    .map((f) => ({ ...f }));
  const pickedSkills = selection.skillIds
    .map((id) => options.skills.find((s) => s.id === id))
    .filter((s): s is RuiSkillItem => Boolean(s))
    .map((s) => ({ ...s }));
  const pickedTools = selection.toolIds
    .map((id) => options.tools.find((t) => t.id === id))
    .filter((t): t is RuiToolItem => Boolean(t))
    .map((t) => ({ ...t }));

  const fileBudget = options.limits.totalMaxChars;
  const fittedFiles = fitBudget(pickedFiles, fileBudget);
  const usedByFiles = fittedFiles.reduce((n, f) => n + f.content.length, 0);
  const fittedSkills = fitBudget(pickedSkills, Math.max(0, fileBudget - usedByFiles));

  const summary: RuiSummary = {
    roleCard: { id: roleCard.id, label: roleCard.label, source: roleCard.source, tok: roleCard.tok },
    fixed: fixed.map((f) => ({ id: f.id, label: f.label, source: f.source, tok: f.tok })),
    files: fittedFiles.map((f) => ({ id: f.id, label: f.label, source: f.source, group: f.group, tok: f.tok })),
    skills: fittedSkills.map((s) => ({ id: s.id, label: s.label, source: s.source, tok: s.tok, description: s.description })),
    tools: pickedTools.map((t) => ({ id: t.id, label: t.label, tok: t.tok, description: t.description })),
    totalTok:
      fixed.reduce((n, f) => n + f.tok, 0) +
      roleCard.tok +
      fittedFiles.reduce((n, f) => n + f.tok, 0) +
      fittedSkills.reduce((n, s) => n + s.tok, 0) +
      pickedTools.reduce((n, t) => n + t.tok, 0),
    estimated: true,
    note: SUMMARY_NOTE,
  };
  return {
    version: 1,
    sessionKey,
    createdAt: new Date().toISOString(),
    source,
    agentId: options.agentId,
    model: selection.model,
    fixed,
    roleCard,
    files: fittedFiles,
    skills: fittedSkills,
    tools: pickedTools,
    summary,
  };
}

export function readRuiSessionStore(stateHome: string): RuiSessionStore {
  try {
    const raw = JSON.parse(fs.readFileSync(ruiPaths(stateHome).sessions, "utf8")) as Partial<RuiSessionStore>;
    return {
      version: typeof raw.version === "number" ? raw.version : 1,
      sessions: raw.sessions && typeof raw.sessions === "object" ? (raw.sessions as Record<string, RuiSnapshot>) : {},
    };
  } catch {
    return { version: 1, sessions: {} };
  }
}

export function getRuiSnapshot(stateHome: string, sessionKey: string): RuiSnapshot | null {
  const store = readRuiSessionStore(stateHome);
  const snap = store.sessions[sessionKey];
  return snap && typeof snap === "object" && snap.summary ? snap : null;
}

/** 首次写入后即冻结：已有快照绝不覆盖（防止新默认值静默改写已有会话） */
export function saveRuiSnapshotIfAbsent(
  stateHome: string,
  sessionKey: string,
  snapshot: RuiSnapshot,
): { written: boolean; existing?: RuiSnapshot } {
  const store = readRuiSessionStore(stateHome);
  if (store.sessions[sessionKey]) return { written: false, existing: store.sessions[sessionKey] };
  store.sessions[sessionKey] = snapshot;
  const { dir, sessions } = ruiPaths(stateHome);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${sessions}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
  fs.renameSync(tmp, sessions);
  return { written: true };
}

export function publicSnapshot(snapshot: RuiSnapshot): Omit<RuiSnapshot, "fixed" | "roleCard" | "files" | "skills" | "tools"> & {
  fixed: Array<Omit<RuiFixedItem, "content">>;
  roleCard: Omit<RuiRoleCardItem, "content"> | null;
  files: Array<Omit<RuiFileItem, "content">>;
  skills: Array<Omit<RuiSkillItem, "content">>;
  tools: RuiToolItem[];
} {
  return {
    version: snapshot.version,
    sessionKey: snapshot.sessionKey,
    createdAt: snapshot.createdAt,
    source: snapshot.source,
    agentId: snapshot.agentId,
    model: snapshot.model,
    fixed: snapshot.fixed.map(({ content: _c, ...rest }) => rest),
    roleCard: snapshot.roleCard ? (({ content: _c, ...rest }) => rest)(snapshot.roleCard) : null,
    files: snapshot.files.map(({ content: _c, ...rest }) => rest),
    skills: snapshot.skills.map(({ content: _c, ...rest }) => rest),
    tools: snapshot.tools,
    summary: snapshot.summary,
  };
}

/** 给已有会话看摘要：有冻结快照用它，没有则按当前默认配置生成一份“默认口径”说明（不落盘） */
export function effectiveRuiSession(
  stateHome: string,
  options: RuiOptions,
  sessionKey: string,
): { bound: boolean; source: "stored" | "default"; snapshot: ReturnType<typeof publicSnapshot> } {
  const stored = getRuiSnapshot(stateHome, sessionKey);
  if (stored) return { bound: true, source: "stored", snapshot: publicSnapshot(stored) };
  let snapshot: RuiSnapshot | null = null;
  try {
    snapshot = buildRuiSnapshot(options, defaultRuiSelection(options), sessionKey, "default");
  } catch {
    snapshot = null;
  }
  if (!snapshot) {
    const empty: RuiSummary = {
      roleCard: null,
      fixed: options.fixed.map((f) => ({ id: f.id, label: f.label, source: f.source, tok: f.tok })),
      files: [],
      skills: [],
      tools: [],
      totalTok: options.fixed.reduce((n, f) => n + f.tok, 0),
      estimated: true,
      note: SUMMARY_NOTE,
    };
    const fallback: RuiSnapshot = {
      version: 1,
      sessionKey,
      createdAt: new Date().toISOString(),
      source: "default",
      agentId: options.agentId,
      model: options.defaultModel,
      fixed: options.fixed,
      roleCard: null,
      files: [],
      skills: [],
      tools: [],
      summary: empty,
    };
    return { bound: false, source: "default", snapshot: publicSnapshot(fallback) };
  }
  return { bound: false, source: "default", snapshot: publicSnapshot(snapshot) };
}
