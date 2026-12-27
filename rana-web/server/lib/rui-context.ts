// Rui RP 上下文准备与快照（纯函数 + 文件读写，无顶层 I/O，便于单测）
// 私有真源：STATE_HOME/rui-rp/config.json、STATE_HOME/rui-rp/sessions.json。
// 上下文分层（2026-12-28）：固定系统基底 / AI 扮演角色 + 我的角色 OC / 世界书 / 补充设定 / 资料·记忆·技能·工具。
// 角色卡正文与文件内容只在运行时读取，不写入公开仓库；接口只在本机回环中间件暴露。
import fs from "node:fs";
import path from "node:path";

export interface RuiFixedFileConfig {
  id: string;
  label?: string;
  file: string;
}

export interface RuiFoldersConfig {
  /** 固定系统基底文件夹（自动扫描其中的 .md，每局全部注入） */
  fixed?: string;
  /** AI 扮演角色文件夹（一张卡一个文件；文件名即 id） */
  aiRoles?: string;
  /** 我的角色 OC 文件夹（可选；文件名即 id） */
  userOcs?: string;
  /** 世界书条目文件夹（多选） */
  worldbook?: string;
  /** 补充设定预设文件夹（多选；另可自由填写文本） */
  extras?: string;
  /** 可选资料文件夹（作为「资料」组勾选） */
  docs?: string;
}

export interface RuiConfig {
  version?: number;
  agentId?: string;
  defaultModel?: string;
  fixedFiles?: RuiFixedFileConfig[];
  rulesFile?: string;
  folders?: RuiFoldersConfig;
  /** 网页准备页默认选中的 AI 角色 id；缺省时依次回退 qqDefaultAiRole / qqDefaultRoleCard / 第一张 */
  defaultAiRole?: string;
  /** 网页准备页默认选中的我的 OC id；空字符串表示默认不选；缺省时回退 qqDefaultUserOc */
  defaultUserOc?: string;
  /** QQ 默认 AI 角色 id */
  qqDefaultAiRole?: string;
  /** QQ 默认我的 OC id */
  qqDefaultUserOc?: string;
  defaultWorldbook?: string[];
  defaultExtras?: string[];
  /** 旧版字段，仅兼容读取，不再参与扫描 */
  qqDefaultRoleCard?: string;
  roleCardDir?: string;
  roleCards?: Array<{ id: string; label?: string; file: string }>;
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

/** 通用卡片条目：AI 角色 / 我的 OC / 世界书 / 补充设定预设 */
export interface RuiCardItem {
  id: string;
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
  /** 是否为配置中的默认候选项（页面显示「默认」标记） */
  default?: boolean;
}

/** 旧版类型名，保留导出以免其他模块引用断裂 */
export type RuiRoleCardItem = RuiCardItem;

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
  aiRoles: RuiCardItem[];
  userOcs: RuiCardItem[];
  worldbook: RuiCardItem[];
  extras: RuiCardItem[];
  files: RuiFileItem[];
  skills: RuiSkillItem[];
  tools: RuiToolItem[];
  models: RuiModelItem[];
  defaults: {
    aiRoleId: string;
    userOcId: string;
    worldbookIds: string[];
    extraPresetIds: string[];
    fileIds: string[];
    skillIds: string[];
    toolIds: string[];
    model: string;
  };
}

export interface RuiSelection {
  aiRoleId: string;
  userOcId: string;
  worldbookIds: string[];
  extraPresetIds: string[];
  extraText: string;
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

export interface RuiExtraSummary {
  presets: RuiSummaryItem[];
  textChars: number;
  textTok: number;
  tok: number;
}

export interface RuiSummary {
  /** 旧版 v1 单角色卡摘要（只兼容读取） */
  roleCard?: { id: string; label: string; source: string; tok: number } | null;
  aiRole?: { id: string; label: string; source: string; tok: number } | null;
  userOc?: { id: string; label: string; source: string; tok: number } | null;
  worldbook?: RuiSummaryItem[];
  extras?: RuiExtraSummary | null;
  fixed: RuiSummaryItem[];
  files: RuiSummaryItem[];
  skills: RuiSummaryItem[];
  tools: RuiSummaryItem[];
  totalTok: number;
  estimated: true;
  note: string;
}

/** 接口对外返回的摘要（统一新旧快照口径；不含正文） */
export interface RuiPublicSummary {
  aiRole: { id: string; label: string; source: string; tok: number } | null;
  userOc: { id: string; label: string; source: string; tok: number } | null;
  worldbook: RuiSummaryItem[];
  extras: RuiExtraSummary | null;
  fixed: RuiSummaryItem[];
  files: RuiSummaryItem[];
  skills: RuiSummaryItem[];
  tools: RuiSummaryItem[];
  totalTok: number;
  estimated: true;
  note: string;
}

export interface RuiExtraSnapshot {
  presets: RuiCardItem[];
  text: string;
  chars: number;
  tok: number;
}

export interface RuiSnapshot {
  version: 1 | 2;
  sessionKey: string;
  createdAt: string;
  source: "prepared" | "default";
  agentId: string;
  model: string;
  fixed: RuiFixedItem[];
  /** 旧版 v1 单角色卡；新快照不再写入 */
  roleCard?: RuiRoleCardItem | null;
  aiRole?: RuiCardItem | null;
  userOc?: RuiCardItem | null;
  worldbook?: RuiCardItem[];
  extras?: RuiExtraSnapshot | null;
  files: RuiFileItem[];
  skills: RuiSkillItem[];
  tools: RuiToolItem[];
  summary: RuiSummary;
}

export interface RuiPublicSnapshot {
  version: number;
  sessionKey: string;
  createdAt: string;
  source: "prepared" | "default";
  agentId: string;
  model: string;
  /** 是否为旧版单角色卡快照（仅用于展示提示） */
  legacy: boolean;
  fixed: Array<Omit<RuiFixedItem, "content">>;
  aiRole: Omit<RuiCardItem, "content"> | null;
  userOc: Omit<RuiCardItem, "content"> | null;
  worldbook: Array<Omit<RuiCardItem, "content">>;
  extras: { presets: Array<Omit<RuiCardItem, "content">>; textChars: number; textTok: number; chars: number; tok: number } | null;
  files: Array<Omit<RuiFileItem, "content">>;
  skills: Array<Omit<RuiSkillItem, "content">>;
  tools: RuiToolItem[];
  summary: RuiPublicSummary;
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
  fixed: "workspace-rui-rp/fixed",
  aiRoles: "workspace-rui-rp/characters",
  userOcs: "workspace-rui-rp/oc",
  worldbook: "workspace-rui-rp/worldbook",
  extras: "workspace-rui-rp/extras",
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

function listFolderCards(stateHome: string, relDir: string, itemMax: number): RuiCardItem[] {
  return listMarkdownDocsUnder(stateHome, relDir).map((doc) => {
    const content = truncateText(doc.content, itemMax);
    return {
      id: doc.stem,
      label: doc.title,
      source: posixRel(`${relDir}/${doc.fileName}`),
      content,
      chars: content.length,
      tok: roughTokens(content),
    };
  });
}

function markCardDefaults(items: RuiCardItem[], defaultIds: string[]): RuiCardItem[] {
  const set = new Set(defaultIds);
  return items.map((item) => ({ ...item, default: set.has(item.id) }));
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
  const itemMaxCfg = Number(cfg.limits?.itemMaxChars);
  const totalMaxCfg = Number(cfg.limits?.totalMaxChars);
  const itemMax = itemMaxCfg > 0 ? itemMaxCfg : 40000;
  const totalMax = totalMaxCfg > 0 ? totalMaxCfg : 160000;
  const defaultModel = String(cfg.defaultModel || "").trim();
  if (!defaultModel) throw new Error("Rui RP 配置缺少 defaultModel");

  const folders = {
    fixed: String(cfg.folders?.fixed || DEFAULT_RUI_FOLDERS.fixed),
    aiRoles: String(cfg.folders?.aiRoles || DEFAULT_RUI_FOLDERS.aiRoles),
    userOcs: String(cfg.folders?.userOcs || DEFAULT_RUI_FOLDERS.userOcs),
    worldbook: String(cfg.folders?.worldbook || DEFAULT_RUI_FOLDERS.worldbook),
    extras: String(cfg.folders?.extras || DEFAULT_RUI_FOLDERS.extras),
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

  const aiRolesRaw = listFolderCards(stateHome, folders.aiRoles, itemMax);
  const userOcsRaw = listFolderCards(stateHome, folders.userOcs, itemMax);
  const worldbookRaw = listFolderCards(stateHome, folders.worldbook, itemMax);
  const extrasRaw = listFolderCards(stateHome, folders.extras, itemMax);

  const aiIds = new Set(aiRolesRaw.map((r) => r.id));
  const aiDefault = [cfg.defaultAiRole, cfg.qqDefaultAiRole, cfg.qqDefaultRoleCard]
    .map((x) => String(x || "").trim())
    .find((id) => id && aiIds.has(id)) ?? aiRolesRaw[0]?.id ?? "";
  const aiRoles = markCardDefaults(aiRolesRaw, aiDefault ? [aiDefault] : []);

  const ocIds = new Set(userOcsRaw.map((r) => r.id));
  const ocDefaultRaw = cfg.defaultUserOc !== undefined ? cfg.defaultUserOc : cfg.qqDefaultUserOc;
  const userOcDefault = String(ocDefaultRaw || "").trim();
  const userOcId = userOcDefault && ocIds.has(userOcDefault) ? userOcDefault : "";
  const userOcs = markCardDefaults(userOcsRaw, userOcId ? [userOcId] : []);

  const worldbookIds = asStringArray(cfg.defaultWorldbook).filter((id) => worldbookRaw.some((w) => w.id === id));
  const worldbook = markCardDefaults(worldbookRaw, worldbookIds);

  const extraPresetIds = asStringArray(cfg.defaultExtras).filter((id) => extrasRaw.some((e) => e.id === id));
  const extras = markCardDefaults(extrasRaw, extraPresetIds);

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

  const models = readOpenclawModels(openclawCfg, defaultModel);
  const modelIds = new Set(models.map((m) => m.id));
  const model = modelIds.has(defaultModel) ? defaultModel : models[0]?.id ?? defaultModel;
  return {
    agentId: String(cfg.agentId || "rui-rp"),
    defaultModel: model,
    limits: { itemMaxChars: itemMax, totalMaxChars: totalMax },
    fixed,
    aiRoles,
    userOcs,
    worldbook,
    extras,
    files,
    skills,
    tools,
    models,
    defaults: {
      aiRoleId: aiDefault,
      userOcId,
      worldbookIds,
      extraPresetIds,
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
  let aiRoleId = typeof obj.aiRoleId === "string" ? obj.aiRoleId.trim() : "";
  // 兼容旧页面缓存或旧调用方：roleCardId 视为 aiRoleId（仅当新字段缺失时）
  if (!aiRoleId && typeof obj.roleCardId === "string") aiRoleId = obj.roleCardId.trim();
  if (!aiRoleId) throw new Error("请先选择 AI 扮演角色（必选）");
  if (!options.aiRoles.some((r) => r.id === aiRoleId)) throw new Error("AI 扮演角色不存在或不可用");

  const userOcId = typeof obj.userOcId === "string" ? obj.userOcId.trim() : "";
  if (userOcId && !options.userOcs.some((r) => r.id === userOcId)) throw new Error("我的角色 OC 不存在或不可用");

  const subset = (label: string, ids: string[], valid: Set<string>): string[] => {
    const out: string[] = [];
    for (const id of ids) {
      if (!valid.has(id)) throw new Error(`${label}不存在：${id}`);
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };
  const worldbookIds = subset("世界书条目", asStringArray(obj.worldbookIds), new Set(options.worldbook.map((w) => w.id)));
  const extraPresetIds = subset("补充设定预设", asStringArray(obj.extraPresetIds), new Set(options.extras.map((e) => e.id)));
  let extraText = typeof obj.extraText === "string" ? obj.extraText.replace(/\r\n/g, "\n").trim() : "";
  if (extraText.length > options.limits.itemMaxChars) extraText = truncateText(extraText, options.limits.itemMaxChars);
  const fileIds = subset("文件上下文", asStringArray(obj.fileIds), new Set(options.files.map((f) => f.id)));
  const skillIds = subset("本地技能", asStringArray(obj.skillIds), new Set(options.skills.map((s) => s.id)));
  const toolIds = subset("工具", asStringArray(obj.toolIds), new Set(options.tools.map((t) => t.id)));
  const model = typeof obj.model === "string" && obj.model.trim() ? obj.model.trim() : options.defaultModel;
  if (!options.models.some((m) => m.id === model)) throw new Error("所选模型不在可用模型列表中");
  return { aiRoleId, userOcId, worldbookIds, extraPresetIds, extraText, fileIds, skillIds, toolIds, model };
}

export function defaultRuiSelection(options: RuiOptions): RuiSelection {
  const aiRoleId = options.aiRoles.some((r) => r.id === options.defaults.aiRoleId) ? options.defaults.aiRoleId : "";
  const userOcId = options.userOcs.some((r) => r.id === options.defaults.userOcId) ? options.defaults.userOcId : "";
  return normalizeRuiSelection(options, {
    aiRoleId,
    userOcId,
    worldbookIds: options.defaults.worldbookIds.filter((id) => options.worldbook.some((w) => w.id === id)),
    extraPresetIds: options.defaults.extraPresetIds.filter((id) => options.extras.some((e) => e.id === id)),
    extraText: "",
    fileIds: options.defaults.fileIds,
    skillIds: options.defaults.skillIds,
    toolIds: options.defaults.toolIds,
    model: options.defaults.model,
  });
}

export function buildRuiSnapshot(options: RuiOptions, selectionInput: RuiSelection, sessionKey: string, source: RuiSnapshot["source"] = "prepared"): RuiSnapshot {
  const selection = normalizeRuiSelection(options, selectionInput);
  const fixed = options.fixed.map((f) => ({ ...f }));
  const aiPick = options.aiRoles.find((r) => r.id === selection.aiRoleId) ?? null;
  if (!aiPick) throw new Error("AI 扮演角色不存在或不可用");
  const ocPick = selection.userOcId ? options.userOcs.find((r) => r.id === selection.userOcId) ?? null : null;
  const wbPicks = selection.worldbookIds
    .map((id) => options.worldbook.find((w) => w.id === id))
    .filter((w): w is RuiCardItem => Boolean(w));
  const extraPicks = selection.extraPresetIds
    .map((id) => options.extras.find((e) => e.id === id))
    .filter((e): e is RuiCardItem => Boolean(e));
  const filePicks = selection.fileIds
    .map((id) => options.files.find((f) => f.id === id))
    .filter((f): f is RuiFileItem => Boolean(f));
  const skillPicks = selection.skillIds
    .map((id) => options.skills.find((s) => s.id === id))
    .filter((s): s is RuiSkillItem => Boolean(s));
  const toolPicks = selection.toolIds
    .map((id) => options.tools.find((t) => t.id === id))
    .filter((t): t is RuiToolItem => Boolean(t));

  // 统一按「AI 角色 → 我的 OC → 世界书 → 补充设定预设 → 补充文本 → 文件/记忆 → 技能」顺序消耗总量预算
  let left = options.limits.totalMaxChars;
  const take = <T extends { content: string; chars: number; tok: number }>(item: T): T | null => {
    if (left <= 0) return null;
    const next = { ...item };
    if (next.content.length > left) {
      next.content = truncateText(next.content, left);
      next.chars = next.content.length;
      next.tok = roughTokens(next.content);
    }
    left -= next.content.length;
    return next;
  };
  const fitList = <T extends { content: string; chars: number; tok: number }>(items: T[]): T[] => {
    const out: T[] = [];
    for (const item of items) {
      if (left <= 0) break;
      const fitted = take(item);
      if (fitted) out.push(fitted);
    }
    return out;
  };

  const aiRole = take(aiPick) ?? { ...aiPick, content: "", chars: 0, tok: 0 };
  const userOc = ocPick ? take(ocPick) : null;
  const worldbook = fitList(wbPicks);
  const extraPresets = fitList(extraPicks);
  let extraText = "";
  let extraTextTok = 0;
  if (selection.extraText) {
    const fittedText = take({ content: selection.extraText, chars: selection.extraText.length, tok: roughTokens(selection.extraText) });
    if (fittedText) {
      extraText = fittedText.content;
      extraTextTok = fittedText.tok;
    }
  }
  const files = fitList(filePicks);
  const skills = fitList(skillPicks);

  const extrasChars = extraPresets.reduce((n, p) => n + p.content.length, 0) + extraText.length;
  const extrasTok = extraPresets.reduce((n, p) => n + p.tok, 0) + extraTextTok;
  const extras: RuiExtraSnapshot | null =
    extraPresets.length > 0 || extraText.trim().length > 0
      ? { presets: extraPresets, text: extraText, chars: extrasChars, tok: extrasTok }
      : null;

  const summary: RuiSummary = {
    aiRole: { id: aiRole.id, label: aiRole.label, source: aiRole.source, tok: aiRole.tok },
    userOc: userOc ? { id: userOc.id, label: userOc.label, source: userOc.source, tok: userOc.tok } : null,
    worldbook: worldbook.map((w) => ({ id: w.id, label: w.label, source: w.source, tok: w.tok })),
    extras: extras
      ? {
          presets: extras.presets.map((p) => ({ id: p.id, label: p.label, source: p.source, tok: p.tok })),
          textChars: extras.text.length,
          textTok: extraTextTok,
          tok: extras.tok,
        }
      : null,
    fixed: fixed.map((f) => ({ id: f.id, label: f.label, source: f.source, tok: f.tok })),
    files: files.map((f) => ({ id: f.id, label: f.label, source: f.source, group: f.group, tok: f.tok })),
    skills: skills.map((s) => ({ id: s.id, label: s.label, source: s.source, tok: s.tok, description: s.description })),
    tools: toolPicks.map((t) => ({ id: t.id, label: t.label, tok: t.tok, description: t.description })),
    totalTok:
      fixed.reduce((n, f) => n + f.tok, 0) +
      aiRole.tok +
      (userOc?.tok ?? 0) +
      worldbook.reduce((n, w) => n + w.tok, 0) +
      (extras?.tok ?? 0) +
      files.reduce((n, f) => n + f.tok, 0) +
      skills.reduce((n, s) => n + s.tok, 0) +
      toolPicks.reduce((n, t) => n + t.tok, 0),
    estimated: true,
    note: SUMMARY_NOTE,
  };
  return {
    version: 2,
    sessionKey,
    createdAt: new Date().toISOString(),
    source,
    agentId: options.agentId,
    model: selection.model,
    fixed,
    aiRole,
    userOc,
    worldbook,
    extras,
    files,
    skills,
    tools: toolPicks,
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
  if (!snap || typeof snap !== "object") return null;
  // 旧版插件写出的默认快照可能没有 summary（甚至没有 model）；只要含任一角色字段就按冻结快照读取
  if (!snap.summary && !snap.roleCard && !snap.aiRole) return null;
  return snap;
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

type StripContent<T> = Omit<T, "content">;

export function publicSnapshot(snapshot: RuiSnapshot): RuiPublicSnapshot {
  const legacyRole = snapshot.roleCard ?? null;
  const legacy = !snapshot.aiRole && Boolean(legacyRole);
  const aiRole = snapshot.aiRole ?? legacyRole;
  const sum = (snapshot.summary ?? {}) as Partial<RuiSummary>;
  const tokOf = (item: { tok?: number; content?: string }) =>
    typeof item.tok === "number" ? item.tok : roughTokens(item.content ?? "");
  const legacySumRole = legacyRole
    ? { id: legacyRole.id, label: legacyRole.label, source: legacyRole.source, tok: tokOf(legacyRole) }
    : null;
  const sumAi = sum.aiRole ?? sum.roleCard ?? legacySumRole;
  const sumOc = sum.userOc ?? null;
  const worldbookItems = snapshot.worldbook ?? [];
  const fixedItems = snapshot.fixed ?? [];
  const fileItems = snapshot.files ?? [];
  const skillItems = snapshot.skills ?? [];
  const toolItems = snapshot.tools ?? [];
  const extrasSnap = snapshot.extras ?? null;
  const sumWorldbook: RuiSummaryItem[] =
    sum.worldbook ??
    worldbookItems.map((w) => ({ id: w.id, label: w.label, source: w.source, tok: tokOf(w) }));
  const sumExtras: RuiExtraSummary | null =
    sum.extras ??
    (extrasSnap
      ? {
          presets: (extrasSnap.presets ?? []).map((p) => ({ id: p.id, label: p.label, source: p.source, tok: tokOf(p) })),
          textChars: (extrasSnap.text ?? "").length,
          textTok: roughTokens(extrasSnap.text ?? ""),
          tok: typeof extrasSnap.tok === "number" ? extrasSnap.tok : 0,
        }
      : null);
  const sumFixed: RuiSummaryItem[] =
    sum.fixed ?? fixedItems.map((f) => ({ id: f.id, label: f.label, source: f.source, tok: tokOf(f) }));
  const sumFiles: RuiSummaryItem[] =
    sum.files ?? fileItems.map((f) => ({ id: f.id, label: f.label, source: f.source, group: f.group, tok: tokOf(f) }));
  const sumSkills: RuiSummaryItem[] =
    sum.skills ??
    skillItems.map((s) => ({ id: s.id, label: s.label, source: s.source, tok: tokOf(s), description: s.description }));
  const sumTools: RuiSummaryItem[] =
    sum.tools ?? toolItems.map((t) => ({ id: t.id, label: t.label, tok: typeof t.tok === "number" ? t.tok : 0, description: t.description }));
  const computedTotal =
    sumFixed.reduce((n, f) => n + f.tok, 0) +
    (sumAi?.tok ?? 0) +
    (sumOc?.tok ?? 0) +
    sumWorldbook.reduce((n, w) => n + w.tok, 0) +
    (sumExtras?.tok ?? 0) +
    sumFiles.reduce((n, f) => n + f.tok, 0) +
    sumSkills.reduce((n, s) => n + s.tok, 0) +
    sumTools.reduce((n, t) => n + t.tok, 0);
  const summary: RuiPublicSummary = {
    aiRole: sumAi ? { id: sumAi.id, label: sumAi.label, source: sumAi.source, tok: sumAi.tok } : null,
    userOc: sumOc ? { id: sumOc.id, label: sumOc.label, source: sumOc.source, tok: sumOc.tok } : null,
    worldbook: sumWorldbook.map((w) => ({ ...w })),
    extras: sumExtras ? { ...sumExtras, presets: sumExtras.presets.map((p) => ({ ...p })) } : null,
    fixed: sumFixed.map((f) => ({ ...f })),
    files: sumFiles.map((f) => ({ ...f })),
    skills: sumSkills.map((s) => ({ ...s })),
    tools: sumTools.map((t) => ({ ...t })),
    totalTok: typeof sum.totalTok === "number" ? sum.totalTok : computedTotal,
    estimated: true,
    note: sum.note || SUMMARY_NOTE,
  };
  return {
    version: snapshot.version ?? 1,
    sessionKey: snapshot.sessionKey,
    createdAt: snapshot.createdAt,
    source: snapshot.source,
    agentId: snapshot.agentId,
    model: snapshot.model || "",
    legacy,
    fixed: fixedItems.map(({ content: _c, ...rest }): StripContent<RuiFixedItem> => rest),
    aiRole: aiRole ? (({ content: _c, ...rest }): StripContent<RuiCardItem> => rest)(aiRole) : null,
    userOc: snapshot.userOc ? (({ content: _c, ...rest }): StripContent<RuiCardItem> => rest)(snapshot.userOc) : null,
    worldbook: worldbookItems.map(({ content: _c, ...rest }): StripContent<RuiCardItem> => rest),
    extras: extrasSnap
      ? {
          presets: (extrasSnap.presets ?? []).map(({ content: _c, ...rest }): StripContent<RuiCardItem> => rest),
          textChars: (extrasSnap.text ?? "").length,
          textTok: roughTokens(extrasSnap.text ?? ""),
          chars: extrasSnap.chars ?? (extrasSnap.text ?? "").length,
          tok: extrasSnap.tok ?? 0,
        }
      : null,
    files: fileItems.map(({ content: _c, ...rest }): StripContent<RuiFileItem> => rest),
    skills: skillItems.map(({ content: _c, ...rest }): StripContent<RuiSkillItem> => rest),
    tools: toolItems,
    summary,
  };
}

/** 给已有会话看摘要：有冻结快照用它，没有则按当前默认配置生成一份“默认口径”说明（不落盘） */
export function effectiveRuiSession(
  stateHome: string,
  options: RuiOptions,
  sessionKey: string,
): { bound: boolean; source: "stored" | "default"; snapshot: RuiPublicSnapshot } {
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
      aiRole: null,
      userOc: null,
      worldbook: [],
      extras: null,
      fixed: options.fixed.map((f) => ({ id: f.id, label: f.label, source: f.source, tok: f.tok })),
      files: [],
      skills: [],
      tools: [],
      totalTok: options.fixed.reduce((n, f) => n + f.tok, 0),
      estimated: true,
      note: SUMMARY_NOTE,
    };
    const fallback: RuiSnapshot = {
      version: 2,
      sessionKey,
      createdAt: new Date().toISOString(),
      source: "default",
      agentId: options.agentId,
      model: options.defaultModel,
      fixed: options.fixed,
      aiRole: null,
      userOc: null,
      worldbook: [],
      extras: null,
      files: [],
      skills: [],
      tools: [],
      summary: empty,
    };
    return { bound: false, source: "default", snapshot: publicSnapshot(fallback) };
  }
  return { bound: false, source: "default", snapshot: publicSnapshot(snapshot) };
}
