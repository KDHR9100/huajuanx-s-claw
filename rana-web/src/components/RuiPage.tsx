// Rui RP 专用页：左侧只看 rui-rp 会话；新建会话先走上下文准备页。
// 分层（2026-12-28）：固定系统基底 → 角色卡（AI 扮演角色 / 我的角色 OC）→ 世界书 → 补充设定 → 资料/记忆/技能/工具。
// 创建后把完整选择冻结到服务端快照；已有会话只展示其实际快照摘要，不被新默认值改写；旧版单角色卡快照兼容读取。
import { useCallback, useEffect, useMemo, useState } from "react";
import ChatStream from "./ChatStream";
import Composer from "./Composer";
import { gateway } from "../lib/gateway";
import { useAppStore } from "../store/useAppStore";
import { fmtSmartTime as fmtTime } from "../lib/fmt";

interface FixedItem {
  id: string;
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
}
interface CardItem {
  id: string;
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
  default?: boolean;
}
interface FileItem {
  id: string;
  group: "docs" | "memory";
  label: string;
  source: string;
  content: string;
  chars: number;
  tok: number;
  default: boolean;
}
interface SkillItem {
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
interface ToolItem {
  id: string;
  label: string;
  description: string;
  tok: number;
  default: boolean;
}
interface ModelItem {
  id: string;
  label: string;
  name: string;
  provider: string;
  contextWindow?: number;
  default: boolean;
}
interface OptionsData {
  ok: boolean;
  error?: string;
  agentId: string;
  defaultModel: string;
  limits: { itemMaxChars: number; totalMaxChars: number };
  fixed: FixedItem[];
  aiRoles: CardItem[];
  userOcs: CardItem[];
  worldbook: CardItem[];
  extras: CardItem[];
  files: FileItem[];
  skills: SkillItem[];
  tools: ToolItem[];
  models: ModelItem[];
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
interface SummaryItem {
  id: string;
  label: string;
  source?: string;
  group?: "docs" | "memory";
  tok: number;
  description?: string;
}
interface ExtraSummary {
  presets: SummaryItem[];
  textChars: number;
  textTok: number;
  tok: number;
}
interface SnapshotSummary {
  aiRole: { id: string; label: string; source: string; tok: number } | null;
  userOc: { id: string; label: string; source: string; tok: number } | null;
  worldbook: SummaryItem[];
  extras: ExtraSummary | null;
  fixed: SummaryItem[];
  files: SummaryItem[];
  skills: SummaryItem[];
  tools: SummaryItem[];
  totalTok: number;
  estimated: true;
  note: string;
}
interface SnapshotView {
  version: number;
  legacy?: boolean;
  sessionKey: string;
  createdAt: string;
  source: "prepared" | "default";
  agentId: string;
  model: string;
  fixed: Array<Omit<FixedItem, "content">>;
  aiRole: Omit<CardItem, "content"> | null;
  userOc: Omit<CardItem, "content"> | null;
  worldbook: Array<Omit<CardItem, "content">>;
  extras: { presets: Array<Omit<CardItem, "content">>; textChars: number; textTok: number; chars: number; tok: number } | null;
  files: Array<Omit<FileItem, "content">>;
  skills: Array<Omit<SkillItem, "content">>;
  tools: ToolItem[];
  summary: SnapshotSummary;
}
interface SessionData {
  ok: boolean;
  bound: boolean;
  source: "stored" | "default";
  snapshot: SnapshotView;
  error?: string;
}

interface PrepSelection {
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

const PREVIEW_KEYS = (kind: string, id: string) => `${kind}:${id}`;
const emptySelection = (): PrepSelection => ({
  aiRoleId: "",
  userOcId: "",
  worldbookIds: [],
  extraPresetIds: [],
  extraText: "",
  fileIds: [],
  skillIds: [],
  toolIds: [],
  model: "",
});

const roughTok = (text: string) => (text ? Math.ceil(text.length / 4) : 0);
function truncateForEstimate(text: string, maxChars: number): string {
  if (!Number.isFinite(maxChars) || maxChars <= 0 || text.length <= maxChars) return text;
  const notice = `\n\n[已按上下文上限截取，原文 ${text.length} 字符]`;
  if (maxChars <= notice.length) return text.slice(0, maxChars);
  return text.slice(0, maxChars - notice.length) + notice;
}

/** 与服务端 buildRuiSnapshot 相同的消耗顺序与截断口径，保证页面估算和最终快照一致 */
function estimateContextTokens(options: OptionsData, selection: PrepSelection): number {
  let left = options.limits.totalMaxChars;
  const take = (content: string): string | null => {
    if (left <= 0) return null;
    const fitted = content.length > left ? truncateForEstimate(content, left) : content;
    left -= fitted.length;
    return fitted;
  };
  let total = options.fixed.reduce((n, f) => n + f.tok, 0);
  total += options.tools.filter((t) => selection.toolIds.includes(t.id)).reduce((n, t) => n + t.tok, 0);

  const ai = options.aiRoles.find((r) => r.id === selection.aiRoleId);
  if (ai) total += roughTok(take(ai.content) ?? "");
  if (selection.userOcId) {
    const oc = options.userOcs.find((r) => r.id === selection.userOcId);
    if (oc) total += roughTok(take(oc.content) ?? "");
  }
  for (const id of selection.worldbookIds) {
    if (left <= 0) break;
    const item = options.worldbook.find((w) => w.id === id);
    if (item) total += roughTok(take(item.content) ?? "");
  }
  for (const id of selection.extraPresetIds) {
    if (left <= 0) break;
    const item = options.extras.find((e) => e.id === id);
    if (item) total += roughTok(take(item.content) ?? "");
  }
  const extraText = selection.extraText.trim();
  if (extraText) total += roughTok(take(extraText) ?? "");
  for (const id of selection.fileIds) {
    if (left <= 0) break;
    const item = options.files.find((f) => f.id === id);
    if (item) total += roughTok(take(item.content) ?? "");
  }
  for (const id of selection.skillIds) {
    if (left <= 0) break;
    const item = options.skills.find((s) => s.id === id);
    if (item) total += roughTok(take(item.content) ?? "");
  }
  return total;
}

function defaultsSelection(o: OptionsData): PrepSelection {
  return {
    aiRoleId: "",
    userOcId: o.defaults.userOcId,
    worldbookIds: [...o.defaults.worldbookIds],
    extraPresetIds: [...o.defaults.extraPresetIds],
    extraText: "",
    fileIds: [...o.defaults.fileIds],
    skillIds: [...o.defaults.skillIds],
    toolIds: [...o.defaults.toolIds],
    model: o.defaults.model,
  };
}

export default function RuiPage() {
  const sessions = useAppStore((s) => s.sessions);
  const currentKey = useAppStore((s) => s.currentKey);
  const conn = useAppStore((s) => s.conn);
  const setCurrentKey = useAppStore((s) => s.setCurrentKey);
  const [options, setOptions] = useState<OptionsData | null>(null);
  const [optionsError, setOptionsError] = useState("");
  const [prepOpen, setPrepOpen] = useState(false);
  const [selection, setSelection] = useState<PrepSelection>(emptySelection);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [activeKey, setActiveKey] = useState<string | undefined>(undefined);
  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [ctxOpen, setCtxOpen] = useState(false);

  const ruiSessions = useMemo(
    () => sessions.filter((s) => s.agentId === "rui-rp").sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
    [sessions],
  );

  const loadOptions = useCallback(async (): Promise<OptionsData | null> => {
    setOptionsError("");
    try {
      const res = await fetch("/__rana/rui/options");
      const j = (await res.json()) as OptionsData;
      if (!res.ok || !j.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setOptions(j);
      return j;
    } catch (e) {
      setOptionsError((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  // 从原「会话」页切过来时，如果当前选中的就是 Rui 会话，直接显示它
  useEffect(() => {
    const row = sessions.find((s) => s.key === currentKey);
    if (row?.agentId === "rui-rp" && !prepOpen) setActiveKey(currentKey);
    // 只在初始或会话列表补齐时贴近当前会话；用户点「新建」时 prepOpen 已置 true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions.length]);

  const loadSessionData = useCallback(async (key: string) => {
    setSessionLoading(true);
    setSessionError("");
    try {
      const res = await fetch(`/__rana/rui/session?key=${encodeURIComponent(key)}`);
      const j = (await res.json()) as SessionData;
      if (!res.ok || !j.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setSessionData(j);
    } catch (e) {
      setSessionData(null);
      setSessionError((e as Error).message);
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeKey || prepOpen) return;
    setSessionData(null);
    void loadSessionData(activeKey);
  }, [activeKey, prepOpen, loadSessionData]);

  const startPrep = () => {
    setSubmitError("");
    setExpanded({});
    setPrepOpen(true);
    setActiveKey(undefined);
    setSessionData(null);
    setCtxOpen(false);
    // 每次进入准备页都重新扫描目录，放进去的新文件不用刷新整页就能看到
    void loadOptions().then((fresh) => {
      const o = fresh ?? options;
      if (!o) return;
      setSelection(defaultsSelection(o));
    });
  };

  const refreshOptionsKeepSelection = async () => {
    const fresh = await loadOptions();
    if (!fresh) return;
    setSelection((prev) => ({
      aiRoleId: fresh.aiRoles.some((r) => r.id === prev.aiRoleId) ? prev.aiRoleId : "",
      userOcId: fresh.userOcs.some((r) => r.id === prev.userOcId) ? prev.userOcId : "",
      worldbookIds: prev.worldbookIds.filter((id) => fresh.worldbook.some((w) => w.id === id)),
      extraPresetIds: prev.extraPresetIds.filter((id) => fresh.extras.some((e) => e.id === id)),
      extraText: prev.extraText,
      fileIds: prev.fileIds.filter((id) => fresh.files.some((f) => f.id === id)),
      skillIds: prev.skillIds.filter((id) => fresh.skills.some((s) => s.id === id)),
      toolIds: prev.toolIds.filter((id) => fresh.tools.some((t) => t.id === id)),
      model: fresh.models.some((m) => m.id === prev.model) ? prev.model : fresh.defaults.model,
    }));
  };

  const selectSession = (key: string) => {
    if (key === activeKey && !prepOpen) return;
    setPrepOpen(false);
    setSubmitError("");
    setCtxOpen(false);
    setActiveKey(key);
    setCurrentKey(key);
    void gateway.loadHistory(key);
  };

  const deleteSession = (key: string, title: string) => {
    if (!window.confirm(`确定删除 Rui 会话「${title}」吗？删除后不可恢复。`)) return;
    void gateway
      .deleteSession(key)
      .then(() => {
        if (activeKey === key) {
          setActiveKey(undefined);
          setSessionData(null);
        }
      })
      .catch((e) => window.alert(`删除失败：${(e as Error).message}`));
  };

  const toggleKey = (key: string) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  const toggleArray = (field: "worldbookIds" | "extraPresetIds" | "fileIds" | "skillIds" | "toolIds", id: string) =>
    setSelection((prev) => ({
      ...prev,
      [field]: prev[field].includes(id) ? prev[field].filter((x) => x !== id) : [...prev[field], id],
    }));

  const estimatedTok = useMemo(() => (options ? estimateContextTokens(options, selection) : 0), [options, selection]);
  const fixedTok = useMemo(() => (options ? options.fixed.reduce((n, f) => n + f.tok, 0) : 0), [options]);
  const totalBudget = options?.limits.totalMaxChars ?? 0;
  const totalSelectedChars = useMemo(() => {
    if (!options) return 0;
    let chars = 0;
    const add = (content?: string) => {
      chars += content?.length ?? 0;
    };
    add(options.aiRoles.find((r) => r.id === selection.aiRoleId)?.content);
    add(options.userOcs.find((r) => r.id === selection.userOcId)?.content);
    for (const id of selection.worldbookIds) add(options.worldbook.find((w) => w.id === id)?.content);
    for (const id of selection.extraPresetIds) add(options.extras.find((e) => e.id === id)?.content);
    add(selection.extraText.trim());
    for (const id of selection.fileIds) add(options.files.find((f) => f.id === id)?.content);
    for (const id of selection.skillIds) add(options.skills.find((s) => s.id === id)?.content);
    return chars;
  }, [options, selection]);

  const submitPrep = async () => {
    if (!options || submitting) return;
    if (!selection.aiRoleId) {
      setSubmitError("请先选择 AI 扮演角色（必选）");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    let createdKey = "";
    try {
      const pending = await gateway.createSession("rui-rp");
      createdKey = await gateway.waitForCreatedKey(pending);
      const payload = {
        sessionKey: createdKey,
        selection: {
          aiRoleId: selection.aiRoleId,
          userOcId: selection.userOcId,
          worldbookIds: selection.worldbookIds,
          extraPresetIds: selection.extraPresetIds,
          extraText: selection.extraText,
          fileIds: selection.fileIds,
          skillIds: selection.skillIds,
          toolIds: selection.toolIds,
          model: selection.model || options.defaultModel,
        },
      };
      const res = await fetch("/__rana/rui/session/bind", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = (await res.json()) as { ok?: boolean; error?: string; snapshot?: SnapshotView };
      if (!res.ok || !j.ok || !j.snapshot) throw new Error(j.error ?? `绑定上下文失败（HTTP ${res.status}）`);
      const stamp = new Date().toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      await gateway.renameSession(createdKey, `Rui RP · ${stamp}`).catch(() => {});
      await gateway.setModel(createdKey, selection.model || options.defaultModel).catch((e) => console.warn("设置 Rui 模型失败:", e));
      setSessionData({ ok: true, bound: true, source: "stored", snapshot: j.snapshot });
      setPrepOpen(false);
      setActiveKey(createdKey);
      setCurrentKey(createdKey);
      setCtxOpen(false);
      void gateway.loadHistory(createdKey);
    } catch (e) {
      setSubmitError((e as Error).message);
      if (createdKey) {
        // 绑定失败的半成品会话不留在列表里误导继续聊；失败则留给原会话页手动删除
        void gateway.deleteSession(createdKey).catch(() => {});
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activeRow = activeKey ? ruiSessions.find((s) => s.key === activeKey) : undefined;
  const currentModelRef = activeRow?.model
    ? activeRow.modelProvider
      ? `${activeRow.modelProvider}/${activeRow.model}`
      : activeRow.model
    : "";
  const modelChoices = options?.models ?? [];

  const changeModel = async (value: string) => {
    if (!activeKey || !value) return;
    try {
      await gateway.setModel(activeKey, value);
    } catch (e) {
      window.alert(`切换模型失败：${(e as Error).message}`);
    }
  };

  const renderPreview = (kind: string, id: string, content: string) => {
    const key = PREVIEW_KEYS(kind, id);
    const open = Boolean(expanded[key]);
    return (
      <>
        <button className="rui-link-btn" onClick={() => toggleKey(key)}>
          {open ? "收起文本" : "展开查看文本"}
        </button>
        {open && <pre className="rui-preview">{content}</pre>}
      </>
    );
  };

  return (
    <div className="rui-page">
      <aside className="rui-sidebar">
        <div className="rui-side-head">
          <div>
            <div className="rui-kicker">独立角色 · 独立记忆</div>
            <h2>Rui RP</h2>
          </div>
          <button className="btn tifa rui-new-btn" onClick={startPrep} disabled={submitting}>
            ＋ 新建 Rui 会话
          </button>
        </div>
        <div className="rui-side-note">
          {options ? `默认模型 ${options.defaultModel} · 上下文每次开聊前可选` : optionsError ? `配置读取失败：${optionsError}` : "读取 Rui 配置中…"}
        </div>
        <div className="rui-session-list">
          {ruiSessions.length === 0 && <div className="rui-empty">还没有 Rui RP 会话。点上方「新建 Rui 会话」先检查并选择上下文。</div>}
          {ruiSessions.map((s) => (
            <div
              key={s.key}
              className={`rui-session-item${s.key === activeKey && !prepOpen ? " active" : ""}`}
              role="button"
              tabIndex={0}
              onClick={() => selectSession(s.key)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && selectSession(s.key)}
            >
              <div className="rui-session-title">
                <span>{s.title || "Rui RP 会话"}</span>
                <button
                  className="s-delete"
                  title="删除会话"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteSession(s.key, s.title || "Rui RP 会话");
                  }}
                >
                  ✕
                </button>
              </div>
              <div className="rui-session-meta">
                {s.updatedAt ? <span>{fmtTime(s.updatedAt)}</span> : null}
                {s.model ? <span>{s.model.split("/").pop()}</span> : null}
              </div>
            </div>
          ))}
        </div>
        <div className="rui-side-foot">这些会话也会出现在「💬 会话」页，可回去继续非首次会话；新建仍在本页完成准备。</div>
      </aside>

      <section className="rui-content">
        {prepOpen && (
          <div className="rui-prep">
            <div className="rui-prep-head">
              <div>
                <div className="rui-kicker">新建 Rui 会话</div>
                <h2>上下文准备</h2>
                <p className="rui-prep-desc">
                  按层选择这一局的上下文：固定系统基底与 AI 扮演角色必带，我的角色 OC、世界书、补充设定按需配置。确认后会冻结到本局快照，已有会话不会被新默认值改写。
                </p>
              </div>
              <div className="rui-prep-actions">
                <button className="btn sm" onClick={() => void refreshOptionsKeepSelection()} disabled={submitting}>
                  刷新目录
                </button>
                <button className="btn ghost" onClick={() => setPrepOpen(false)} disabled={submitting}>
                  取消
                </button>
              </div>
            </div>

            {!options && !optionsError && <div className="rui-empty">读取可选上下文…</div>}
            {optionsError && (
              <div className="rui-err">
                ⚠ {optionsError}{" "}
                <button className="btn sm" onClick={() => void loadOptions()}>
                  重试
                </button>
              </div>
            )}

            {options && (
              <div className="rui-prep-body">
                <section className="rui-section">
                  <h3>固定系统基底</h3>
                  <p className="rui-section-hint">平台规则与 Rui RP 通用规则固定加载，始终最高优先级；不写具体角色身份或本局剧情。</p>
                  {options.fixed.map((f) => (
                    <div className="rui-item" key={f.id}>
                      <span className="rui-badge fixed">固定加载</span>
                      <div className="rui-item-main">
                        <div className="rui-item-title">{f.label}</div>
                        <div className="rui-item-sub">
                          来源：{f.source} · 约 {f.tok} tok
                        </div>
                        {renderPreview("fixed", f.id, f.content)}
                      </div>
                    </div>
                  ))}
                </section>

                <section className="rui-section">
                  <h3>角色卡</h3>
                  <p className="rui-section-hint">AI 扮演角色与我的角色 OC 分开选择，可以同时加载；选择其中一张不会替换或改变另一张的身份。</p>
                  <div className="rui-group">
                    <div className="rui-group-title">🎭 AI 扮演角色（必选一张）</div>
                    {options.aiRoles.length === 0 && (
                      <div className="rui-muted">没有可选的 AI 扮演角色（把 .md 放进 workspace-rui-rp/characters/）。</div>
                    )}
                    {options.aiRoles.map((rc) => {
                      const checked = selection.aiRoleId === rc.id;
                      return (
                        <label className={`rui-item rui-radio${checked ? " selected" : ""}`} key={rc.id}>
                          <input
                            type="radio"
                            name="rui-ai-role"
                            checked={checked}
                            onChange={() => setSelection((p) => ({ ...p, aiRoleId: rc.id }))}
                          />
                          <div className="rui-item-main">
                            <div className="rui-item-title">
                              {rc.label} <span className="rui-badge required">AI 角色 · 必选</span>
                            </div>
                            <div className="rui-item-sub">
                              来源：{rc.source} · 约 {rc.tok} tok{rc.default ? " · 默认候选" : ""}
                            </div>
                            {renderPreview("ai-role", rc.id, rc.content)}
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="rui-group">
                    <div className="rui-group-title">🧑 我的角色 OC（可选，至多一张）</div>
                    <p className="rui-section-hint">只作为用户角色资料提供给模型，不授权模型代替你扮演；选中 Rui 时同样只是资料。</p>
                    <label className={`rui-item rui-radio${selection.userOcId === "" ? " selected" : ""}`}>
                      <input
                        type="radio"
                        name="rui-user-oc"
                        checked={selection.userOcId === ""}
                        onChange={() => setSelection((p) => ({ ...p, userOcId: "" }))}
                      />
                      <div className="rui-item-main">
                        <div className="rui-item-title">
                          不选择我的 OC <span className="rui-badge off">本局不加载</span>
                        </div>
                        <div className="rui-item-sub">由你自行扮演用户角色，模型不读取额外 OC 设定。</div>
                      </div>
                    </label>
                    {options.userOcs.map((oc) => {
                      const checked = selection.userOcId === oc.id;
                      return (
                        <label className={`rui-item rui-radio${checked ? " selected" : ""}`} key={oc.id}>
                          <input
                            type="radio"
                            name="rui-user-oc"
                            checked={checked}
                            onChange={() => setSelection((p) => ({ ...p, userOcId: oc.id }))}
                          />
                          <div className="rui-item-main">
                            <div className="rui-item-title">
                              {oc.label} <span className="rui-badge fixed">我的 OC · 可选</span>
                            </div>
                            <div className="rui-item-sub">
                              来源：{oc.source} · 约 {oc.tok} tok{oc.default ? " · 默认勾选" : ""}
                            </div>
                            {renderPreview("user-oc", oc.id, oc.content)}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </section>

                <section className="rui-section">
                  <h3>世界书</h3>
                  <p className="rui-section-hint">
                    按条目多选，只提供本局共享事实（世界观、地点、人物关系、持续剧情事实等）；未勾选的条目不会进入本局。新文件放进 workspace-rui-rp/worldbook/ 后点上方「刷新目录」即可看到。
                  </p>
                  {options.worldbook.length === 0 && (
                    <div className="rui-muted">没有可选的世界书条目（把 .md 放进 workspace-rui-rp/worldbook/）。</div>
                  )}
                  {options.worldbook.map((w) => {
                    const checked = selection.worldbookIds.includes(w.id);
                    return (
                      <label className={`rui-item rui-check${checked ? " selected" : ""}`} key={w.id}>
                        <input type="checkbox" checked={checked} onChange={() => toggleArray("worldbookIds", w.id)} />
                        <div className="rui-item-main">
                          <div className="rui-item-title">
                            {w.label} <span className={`rui-badge ${checked ? "on" : "off"}`}>{checked ? "将加载" : "不加载"}</span>
                          </div>
                          <div className="rui-item-sub">
                            来源：{w.source} · 约 {w.tok} tok{w.default ? " · 默认勾选" : ""}
                          </div>
                          {renderPreview("worldbook", w.id, w.content)}
                        </div>
                      </label>
                    );
                  })}
                </section>

                <section className="rui-section">
                  <h3>补充设定</h3>
                  <p className="rui-section-hint">
                    本局临时要求：开场场景、叙述视角、文风、剧情节奏、关系起点、内容范围或其他特殊约定。可勾选预设，也可在下方自由编辑；只调整本局表现，不得改写角色身份与固定规则。
                  </p>
                  {options.extras.length === 0 && (
                    <div className="rui-muted">没有可选的补充设定预设（可把 .md 放进 workspace-rui-rp/extras/）。</div>
                  )}
                  {options.extras.map((e) => {
                    const checked = selection.extraPresetIds.includes(e.id);
                    return (
                      <label className={`rui-item rui-check${checked ? " selected" : ""}`} key={e.id}>
                        <input type="checkbox" checked={checked} onChange={() => toggleArray("extraPresetIds", e.id)} />
                        <div className="rui-item-main">
                          <div className="rui-item-title">
                            {e.label} <span className={`rui-badge ${checked ? "on" : "off"}`}>{checked ? "将加载" : "不加载"}</span>
                          </div>
                          <div className="rui-item-sub">
                            来源：{e.source} · 约 {e.tok} tok{e.default ? " · 默认勾选" : ""}
                          </div>
                          {renderPreview("extra", e.id, e.content)}
                        </div>
                      </label>
                    );
                  })}
                  <div className="rui-extra-text">
                    <div className="rui-extra-text-head">
                      <span>本局补充文本（可留空）</span>
                      <span className="rui-char-count">
                        {selection.extraText.length} / {options.limits.itemMaxChars}
                      </span>
                    </div>
                    <textarea
                      className="rui-textarea"
                      rows={5}
                      value={selection.extraText}
                      maxLength={options.limits.itemMaxChars}
                      placeholder="例如：开场从雨夜便利店开始；叙述偏克制；关系从刚认识不久开始……（会随本局快照冻结）"
                      onChange={(ev) => setSelection((p) => ({ ...p, extraText: ev.target.value }))}
                    />
                    {selection.extraText && (
                      <button className="rui-link-btn" onClick={() => setSelection((p) => ({ ...p, extraText: "" }))}>
                        清空文本
                      </button>
                    )}
                  </div>
                </section>

                <section className="rui-section">
                  <h3>可选文件上下文</h3>
                  <p className="rui-section-hint">
                    按「资料」和「记忆」分组；未勾选的文件不会注入本会话。新放进 workspace-rui-rp/docs 的 .md 会自动出现在「资料」里，放好后点上方「刷新目录」即可。
                  </p>
                  {(["docs", "memory"] as const).map((group) => {
                    const rows = options.files.filter((f) => f.group === group);
                    return (
                      <div key={group} className="rui-group">
                        <div className="rui-group-title">{group === "docs" ? "📁 资料" : "🧠 记忆"}</div>
                        {rows.length === 0 && <div className="rui-muted">没有可选的{group === "docs" ? "资料" : "记忆"}文件</div>}
                        {rows.map((f) => {
                          const checked = selection.fileIds.includes(f.id);
                          return (
                            <label className={`rui-item rui-check${checked ? " selected" : ""}`} key={f.id}>
                              <input type="checkbox" checked={checked} onChange={() => toggleArray("fileIds", f.id)} />
                              <div className="rui-item-main">
                                <div className="rui-item-title">
                                  {f.label} <span className={`rui-badge ${checked ? "on" : "off"}`}>{checked ? "将加载" : "不加载"}</span>
                                </div>
                                <div className="rui-item-sub">
                                  来源：{f.source} · 约 {f.tok} tok{f.default ? " · 默认勾选" : ""}
                                </div>
                                {renderPreview("file", f.id, f.content)}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    );
                  })}
                </section>

                <section className="rui-section">
                  <h3>本地技能</h3>
                  <p className="rui-section-hint">选中的本地技能只以说明文本注入本次会话；不会自动获得技能依赖的脚本或外部工具。</p>
                  {options.skills.length === 0 && <div className="rui-muted">没有可选的本地技能（可稍后把技能目录放进 Rui workspace/skills 或 workspace-main/skills）。</div>}
                  {options.skills.map((s) => {
                    const checked = selection.skillIds.includes(s.id);
                    return (
                      <label className={`rui-item rui-check${checked ? " selected" : ""}`} key={s.id}>
                        <input type="checkbox" checked={checked} onChange={() => toggleArray("skillIds", s.id)} />
                        <div className="rui-item-main">
                          <div className="rui-item-title">
                            {s.name} <span className={`rui-badge ${checked ? "on" : "off"}`}>{checked ? "将加载" : "不加载"}</span>
                          </div>
                          <div className="rui-item-sub">
                            来源：{s.source} · 约 {s.tok} tok
                          </div>
                          {s.description && <div className="rui-item-desc">{s.description}</div>}
                          {renderPreview("skill", s.id, s.content)}
                        </div>
                      </label>
                    );
                  })}
                </section>

                <section className="rui-section">
                  <h3>工具</h3>
                  <p className="rui-section-hint">只提供以下安全内置工具；未勾选的工具不会进入本会话模型的可调用工具列表。exec、MCP、浏览器等不提供。</p>
                  {options.tools.map((t) => {
                    const checked = selection.toolIds.includes(t.id);
                    return (
                      <label className={`rui-item rui-check${checked ? " selected" : ""}`} key={t.id}>
                        <input type="checkbox" checked={checked} onChange={() => toggleArray("toolIds", t.id)} />
                        <div className="rui-item-main">
                          <div className="rui-item-title">
                            {t.label} <code className="rui-code">{t.id}</code>{" "}
                            <span className={`rui-badge ${checked ? "on" : "off"}`}>{checked ? "将开放" : "不开放"}</span>
                          </div>
                          <div className="rui-item-sub">
                            约 {t.tok} tok（工具说明粗估）· {t.description}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </section>

                <section className="rui-section">
                  <h3>模型</h3>
                  <p className="rui-section-hint">默认使用 {options.defaultModel}；创建后也可以在聊天页顶部随时切换模型。</p>
                  <select className="rui-select" value={selection.model || options.defaultModel} onChange={(e) => setSelection((p) => ({ ...p, model: e.target.value }))}>
                    {modelChoices.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id === options.defaultModel ? `${m.id}（默认）` : m.id}
                      </option>
                    ))}
                  </select>
                </section>
              </div>
            )}

            {options && (
              <div className="rui-prep-foot">
                <div className="rui-total">
                  预计上下文约 <b>{estimatedTok.toLocaleString()}</b> tokens
                  <span>（含固定基底约 {fixedTok.toLocaleString()}；按字符数 / 4 粗估，不含聊天历史）</span>
                  {totalSelectedChars > totalBudget && (
                    <span className="rui-total-warn">已超过总量上限 {totalBudget.toLocaleString()} 字符，超出部分会按层顺序截断。</span>
                  )}
                </div>
                {submitError && <div className="rui-err">⚠ {submitError}</div>}
                <button className="btn tifa rui-start-btn" onClick={() => void submitPrep()} disabled={submitting || !selection.aiRoleId || conn !== "connected"}>
                  {submitting ? "正在创建并冻结上下文…" : "创建 Rui 会话并开始"}
                </button>
                {conn !== "connected" && <span className="rui-muted">等待网关连接…</span>}
              </div>
            )}
          </div>
        )}

        {!prepOpen && !activeKey && (
          <div className="rui-landing">
            <div className="rui-landing-card">
              <div className="rui-kicker">Rui RP</div>
              <h2>开始一局新的 Rui RP</h2>
              <p>每次新建会话前先检查上下文：固定规则与角色卡（AI 扮演角色 / 我的角色 OC）、世界书、补充设定、资料/记忆、本地技能和安全工具。选中的内容会冻结到该会话，之后不会被新默认值改写。</p>
              <button className="btn tifa" onClick={startPrep} disabled={!options && !optionsError}>
                ＋ 新建 Rui 会话
              </button>
              <p className="rui-landing-foot">已有会话可在左侧打开；也可以在「💬 会话」页查看和继续非首次会话。</p>
            </div>
          </div>
        )}

        {!prepOpen && activeKey && (
          <>
            <header className="topbar rui-topbar">
              <span className={`conn-dot ${conn === "connected" ? "ok" : conn === "connecting" ? "wait" : "err"}`} />
              <span className="title">{activeRow?.title || "Rui RP 会话"}</span>
              <span className="rui-agent-tag">Rui RP · rui-rp</span>
              <label className="rui-model-pick" title="切换当前 Rui 会话模型（只影响本会话）">
                <span>模型</span>
                <select value={currentModelRef} onChange={(e) => void changeModel(e.target.value)}>
                  {currentModelRef && !modelChoices.some((m) => m.id === currentModelRef) && <option value={currentModelRef}>{currentModelRef}</option>}
                  {modelChoices.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn ghost" onClick={() => setCtxOpen((v) => !v)} title="查看这个会话创建时实际加载的上下文摘要">
                🧾 本局上下文
              </button>
            </header>

            <div className="rui-chat-body">
              {ctxOpen && (
                <div className="rui-ctx-card">
                  {sessionLoading && <div className="rui-muted">读取本会话上下文摘要…</div>}
                  {sessionError && <div className="rui-err">⚠ {sessionError}</div>}
                  {sessionData && <ContextSummary data={sessionData} />}
                </div>
              )}
              <ChatStream />
              <Composer />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function ContextSummary({ data }: { data: SessionData }) {
  const s = data.snapshot.summary;
  const legacy = Boolean(data.snapshot.legacy);
  return (
    <div>
      <div className="rui-ctx-head">
        <b>本局实际上下文摘要</b>
        <span className="rui-badge fixed">{data.bound ? "创建时冻结" : "未记录快照 · 默认口径"}</span>
        {legacy && <span className="rui-badge off">旧版单角色卡快照</span>}
        <span className="rui-muted">约 {s.totalTok.toLocaleString()} tok</span>
      </div>
      {!data.bound && (
        <div className="rui-ctx-warn">
          这个会话还没有创建时的准备快照：首次真正运行时会按 Rui 默认配置补建并冻结，之后不会随默认值变化；网页新建的会话都会在准备页冻结。
        </div>
      )}
      {legacy && (
        <div className="rui-ctx-warn">
          此会话创建于旧版 Rui RP（单角色卡快照），仍按当时的冻结内容继续运行，不会静默改写；如需新的分层上下文，请新建 Rui 会话。
        </div>
      )}
      <div className="rui-ctx-rows">
        <div>
          <span className="rui-ctx-key">{legacy ? "旧版角色卡" : "AI 扮演角色"}</span>
          <span>{s.aiRole ? `${s.aiRole.label}（${s.aiRole.source} · ~${s.aiRole.tok} tok）` : "无"}</span>
        </div>
        <div>
          <span className="rui-ctx-key">我的角色 OC</span>
          <span>{s.userOc ? `${s.userOc.label}（${s.userOc.source} · ~${s.userOc.tok} tok）` : legacy ? "旧版快照未包含" : "未选择"}</span>
        </div>
        <div>
          <span className="rui-ctx-key">世界书</span>
          <span>
            {s.worldbook.length
              ? s.worldbook.map((w) => `${w.label}（~${w.tok}）`).join("、")
              : legacy
                ? "旧版快照未包含"
                : "未加载"}
          </span>
        </div>
        <div>
          <span className="rui-ctx-key">补充设定</span>
          <span>
            {s.extras
              ? [
                  ...s.extras.presets.map((p) => `${p.label}（~${p.tok}）`),
                  ...(s.extras.textChars > 0 ? [`自定义文本（${s.extras.textChars} 字，~${s.extras.textTok} tok）`] : []),
                ].join("、")
              : legacy
                ? "旧版快照未包含"
                : "未加载"}
          </span>
        </div>
        <div>
          <span className="rui-ctx-key">固定基础</span>
          <span>{s.fixed.map((f) => `${f.label}（~${f.tok}）`).join("、") || "无"}</span>
        </div>
        <div>
          <span className="rui-ctx-key">文件/记忆</span>
          <span>{s.files.length ? s.files.map((f) => `${f.group === "memory" ? "记忆" : "资料"}·${f.label}（~${f.tok}）`).join("、") : "未加载"}</span>
        </div>
        <div>
          <span className="rui-ctx-key">本地技能</span>
          <span>{s.skills.length ? s.skills.map((k) => `${k.label}（~${k.tok}）`).join("、") : "未加载"}</span>
        </div>
        <div>
          <span className="rui-ctx-key">开放工具</span>
          <span>{s.tools.length ? s.tools.map((t) => `${t.id}（~${t.tok}）`).join("、") : "未开放任何工具"}</span>
        </div>
        <div>
          <span className="rui-ctx-key">准备时模型</span>
          <span>{data.snapshot.model}（之后在顶栏切换模型不会改写本局快照）</span>
        </div>
      </div>
      <div className="rui-ctx-note">{s.note}。已有会话只读展示，不会被后续默认勾选改写。</div>
    </div>
  );
}
