import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildRuiOptions,
  buildRuiSnapshot,
  defaultRuiSelection,
  effectiveRuiSession,
  getRuiSnapshot,
  normalizeRuiSelection,
  readRuiSessionStore,
  roughTokens,
  saveRuiSnapshotIfAbsent,
} from "../../server/lib/rui-context";

const tmpRoots: string[] = [];

function makeFixture(limitOverride?: { itemMaxChars?: number; totalMaxChars?: number }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rui-context-test-"));
  tmpRoots.push(root);
  const write = (rel: string, text: string) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, "utf8");
  };
  write("rui-rp/config.json", JSON.stringify({
    version: 2,
    agentId: "rui-rp",
    defaultModel: "deepseek/deepseek-flash",
    qqDefaultAiRole: "ai-b",
    qqDefaultUserOc: "oc-b",
    defaultUserOc: "oc-b",
    defaultWorldbook: ["wb-1"],
    defaultExtras: ["extra-1"],
    folders: {
      fixed: "workspace-rui-rp/fixed",
      aiRoles: "workspace-rui-rp/characters",
      userOcs: "workspace-rui-rp/oc",
      worldbook: "workspace-rui-rp/worldbook",
      extras: "workspace-rui-rp/extras",
      docs: "workspace-rui-rp/docs",
    },
    contextRoot: "workspace-main",
    docsFiles: ["USER.md"],
    docsGlobs: ["projects/*.md"],
    memoryFiles: ["MEMORY.md"],
    memoryGlobs: ["memory/*.md"],
    defaultFiles: ["USER.md", "MEMORY.md"],
    skillDirs: ["workspace-rui-rp/skills", "workspace-main/skills"],
    defaultSkills: [],
    safeTools: [
      { id: "session_status", label: "会话状态", description: "只读状态" },
      { id: "memory_search", label: "记忆检索", description: "只读检索" },
    ],
    defaultTools: ["session_status"],
    limits: {
      itemMaxChars: limitOverride?.itemMaxChars ?? 5000,
      totalMaxChars: limitOverride?.totalMaxChars ?? 20000,
    },
  }, null, 2));

  write("workspace-rui-rp/fixed/PLATFORM.md", "# 平台底线\n平台固定规则");
  write("workspace-rui-rp/fixed/STYLE.md", "没有标题的设定正文");
  write("workspace-rui-rp/fixed/README.md", "说明不应固定注入");
  write("workspace-rui-rp/characters/ai-a.md", "# 角色 A\n角色卡 A 正文");
  write("workspace-rui-rp/characters/ai-b.md", "# 角色 B\n角色卡 B 正文");
  write("workspace-rui-rp/characters/README.md", "# 说明不应成为 AI 角色");
  write("workspace-rui-rp/oc/oc-a.md", "# OC A\n用户角色 A 正文");
  write("workspace-rui-rp/oc/oc-b.md", "# OC B\n用户角色 B 正文");
  write("workspace-rui-rp/worldbook/wb-1.md", "# 世界书一\n共享事实一");
  write("workspace-rui-rp/worldbook/wb-2.md", "# 世界书二\n共享事实二");
  write("workspace-rui-rp/extras/extra-1.md", "# 开场预设\n开场内容一");
  write("workspace-rui-rp/extras/extra-2.md", "# 文风预设\n文风内容二");
  write("workspace-rui-rp/docs/setting-a.md", "# 设定 A\n可勾选设定");
  write("workspace-rui-rp/docs/README.md", "说明不应出现在资料里");
  // 已停用的旧 cards/ 目录不应再被扫描
  write("workspace-rui-rp/cards/old-card.md", "# 旧版混合卡\n不应再出现在候选中");
  write("workspace-main/USER.md", "用户资料正文");
  write("workspace-main/MEMORY.md", "长期记忆正文");
  write("workspace-main/projects/demo.md", "项目资料正文");
  write("workspace-main/memory/2026-12-27.md", "日期记忆正文");
  write("workspace-main/skills/skill-a/SKILL.md", "---\nname: skill-a\ndescription: 技能 A\n---\n# 技能 A 正文");
  write("workspace-rui-rp/skills/skill-b/SKILL.md", "---\nname: skill-b\ndescription: 技能 B\n---\n# 技能 B 正文");
  const openclawCfg = {
    models: {
      providers: {
        deepseek: { models: [{ id: "deepseek-flash", name: "DeepSeek Flash", contextWindow: 1000000 }] },
        other: { models: [{ id: "other-model", name: "Other" }] },
      },
    },
  };
  return { root, openclawCfg };
}

afterEach(() => {
  while (tmpRoots.length) {
    const root = tmpRoots.pop();
    if (root) fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("Rui RP 上下文分层、快照与旧版兼容", () => {
  it("候选按四层扫描目录返回：固定基底 / AI 角色 / 我的 OC / 世界书 / 补充设定，旧 cards 不再参与", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);

    expect(options.agentId).toBe("rui-rp");
    expect(options.defaultModel).toBe("deepseek/deepseek-flash");
    expect(options.fixed.map((f) => f.label)).toEqual(["平台底线", "STYLE"]);
    expect(options.aiRoles.map((r) => r.id)).toEqual(["ai-a", "ai-b"]);
    expect(options.aiRoles.map((r) => r.label)).toEqual(["角色 A", "角色 B"]);
    expect(options.aiRoles.find((r) => r.default)?.id).toBe("ai-b");
    expect(options.userOcs.map((r) => r.id)).toEqual(["oc-a", "oc-b"]);
    expect(options.userOcs.find((r) => r.default)?.id).toBe("oc-b");
    expect(options.worldbook.map((w) => w.id)).toEqual(["wb-1", "wb-2"]);
    expect(options.worldbook.find((w) => w.default)?.id).toBe("wb-1");
    expect(options.extras.map((e) => e.id)).toEqual(["extra-1", "extra-2"]);
    expect(options.extras.find((e) => e.default)?.id).toBe("extra-1");

    expect(options.aiRoles.some((r) => r.id === "old-card")).toBe(false);
    expect(options.aiRoles.some((r) => r.source.includes("README"))).toBe(false);
    expect(options.files.filter((f) => f.group === "docs").map((f) => f.id)).toEqual([
      "USER.md",
      "rui-docs/setting-a",
      "projects/demo.md",
    ]);
    expect(options.files.find((f) => f.id === "rui-docs/setting-a")?.label).toBe("设定 A（setting-a.md）");
    expect(options.files.filter((f) => f.group === "memory").map((f) => f.id)).toEqual(["MEMORY.md", "memory/2026-12-27.md"]);
    expect(options.skills.map((s) => s.id)).toEqual(["skill-a", "skill-b"]);
    expect(options.tools.map((t) => t.id)).toEqual(["session_status", "memory_search"]);
    expect(options.defaults.aiRoleId).toBe("ai-b");
    expect(options.defaults.userOcId).toBe("oc-b");
    expect(options.defaults.worldbookIds).toEqual(["wb-1"]);
    expect(options.defaults.extraPresetIds).toEqual(["extra-1"]);
    expect(options.defaults.fileIds.sort()).toEqual(["MEMORY.md", "USER.md"]);
    expect(options.defaults.toolIds).toEqual(["session_status"]);
    expect(options.models.map((m) => m.id)).toContain("deepseek/deepseek-flash");
  });

  it("校验选择：AI 角色必选、我的 OC 可不选；所有不存在的内容 id 都会被拒绝", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);

    expect(() => normalizeRuiSelection(options, { fileIds: [], skillIds: [], toolIds: [] })).toThrow(/AI 扮演角色/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "missing" })).toThrow(/AI 扮演角色/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", userOcId: "missing" })).toThrow(/我的角色 OC/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", worldbookIds: ["missing"] })).toThrow(/世界书条目/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", extraPresetIds: ["missing"] })).toThrow(/补充设定预设/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", fileIds: ["../secret.md"] })).toThrow(/文件上下文/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", skillIds: ["missing"] })).toThrow(/本地技能/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", toolIds: ["exec"] })).toThrow(/工具/);
    expect(() => normalizeRuiSelection(options, { aiRoleId: "ai-a", model: "deepseek/unknown" })).toThrow(/模型/);

    const minimal = normalizeRuiSelection(options, { aiRoleId: "ai-a" });
    expect(minimal.userOcId).toBe("");
    expect(minimal.worldbookIds).toEqual([]);
    expect(minimal.extraPresetIds).toEqual([]);
    expect(minimal.extraText).toBe("");
  });

  it("快照严格等于勾选项：AI 角色与 OC 可同时加载，未选的世界书/预设/文件/技能/工具都不进入快照", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const snapshot = buildRuiSnapshot(options, {
      aiRoleId: "ai-a",
      userOcId: "oc-b",
      worldbookIds: ["wb-2"],
      extraPresetIds: ["extra-2"],
      extraText: "本局补充：雨夜开场，叙述克制。",
      fileIds: ["USER.md"],
      skillIds: ["skill-a"],
      toolIds: [],
      model: "deepseek/deepseek-flash",
    }, "agent:rui-rp:dashboard:test-1");

    expect(snapshot.version).toBe(2);
    expect(snapshot.aiRole?.id).toBe("ai-a");
    expect(snapshot.aiRole?.content).toContain("角色卡 A 正文");
    expect(snapshot.userOc?.id).toBe("oc-b");
    expect(snapshot.userOc?.content).toContain("用户角色 B 正文");
    expect(snapshot.worldbook?.map((w) => w.id)).toEqual(["wb-2"]);
    expect(snapshot.extras?.presets.map((p) => p.id)).toEqual(["extra-2"]);
    expect(snapshot.extras?.text).toBe("本局补充：雨夜开场，叙述克制。");
    expect(snapshot.files.map((f) => f.id)).toEqual(["USER.md"]);
    expect(snapshot.skills.map((s) => s.id)).toEqual(["skill-a"]);
    expect(snapshot.tools).toEqual([]);

    expect(snapshot.summary.aiRole?.id).toBe("ai-a");
    expect(snapshot.summary.userOc?.id).toBe("oc-b");
    expect(snapshot.summary.worldbook?.map((w) => w.id)).toEqual(["wb-2"]);
    expect(snapshot.summary.extras?.presets.map((p) => p.id)).toEqual(["extra-2"]);
    expect(snapshot.summary.extras?.textChars).toBe("本局补充：雨夜开场，叙述克制。".length);
    expect(snapshot.summary.files.map((f) => f.id)).toEqual(["USER.md"]);
    expect(snapshot.summary.tools).toEqual([]);
    expect(snapshot.files.some((f) => f.id === "MEMORY.md")).toBe(false);
    expect(snapshot.worldbook?.some((w) => w.id === "wb-1")).toBe(false);
    expect(snapshot.extras?.presets.some((p) => p.id === "extra-1")).toBe(false);
    expect(snapshot.summary.totalTok).toBeGreaterThan(0);
    expect(snapshot.summary.totalTok).toBe(
      options.fixed.reduce((n, f) => n + f.tok, 0) +
        (snapshot.aiRole?.tok ?? 0) +
        (snapshot.userOc?.tok ?? 0) +
        (snapshot.worldbook ?? []).reduce((n, w) => n + w.tok, 0) +
        (snapshot.extras?.tok ?? 0) +
        snapshot.files.reduce((n, f) => n + f.tok, 0) +
        snapshot.skills.reduce((n, s) => n + s.tok, 0) +
        snapshot.tools.reduce((n, t) => n + t.tok, 0),
    );
  });

  it("已保存的快照不会被新默认值或重复绑定覆盖，且摘要接口不返回正文", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const key = "agent:rui-rp:dashboard:test-freeze";
    const first = buildRuiSnapshot(options, {
      aiRoleId: "ai-a",
      userOcId: "oc-a",
      worldbookIds: ["wb-1"],
      extraPresetIds: ["extra-1"],
      extraText: "第一局补充",
      fileIds: [],
      skillIds: [],
      toolIds: ["session_status"],
      model: "deepseek/deepseek-flash",
    }, key);
    expect(saveRuiSnapshotIfAbsent(root, key, first).written).toBe(true);

    const changed = {
      ...options,
      defaults: {
        ...options.defaults,
        aiRoleId: "ai-b",
        userOcId: "oc-b",
        worldbookIds: ["wb-2"],
        extraPresetIds: ["extra-2"],
        fileIds: ["MEMORY.md"],
      },
    };
    const second = buildRuiSnapshot(changed, defaultRuiSelection(changed), key);
    const again = saveRuiSnapshotIfAbsent(root, key, second);
    expect(again.written).toBe(false);
    const stored = getRuiSnapshot(root, key);
    expect(stored?.aiRole?.id).toBe("ai-a");
    expect(stored?.userOc?.id).toBe("oc-a");
    expect(stored?.worldbook?.map((w) => w.id)).toEqual(["wb-1"]);
    expect(stored?.extras?.presets.map((p) => p.id)).toEqual(["extra-1"]);
    expect(stored?.extras?.text).toBe("第一局补充");
    expect(stored?.files).toEqual([]);
    expect(stored?.tools.map((t) => t.id)).toEqual(["session_status"]);
    expect(readRuiSessionStore(root).sessions[key]?.summary.aiRole?.id).toBe("ai-a");

    const eff = effectiveRuiSession(root, options, key);
    expect(eff.bound).toBe(true);
    expect(eff.snapshot.legacy).toBe(false);
    expect(eff.snapshot.summary.aiRole?.id).toBe("ai-a");
    expect(JSON.stringify(eff.snapshot)).not.toContain("角色卡 A 正文");
    expect(JSON.stringify(eff.snapshot)).not.toContain("第一局补充");
    expect(JSON.stringify(eff.snapshot)).not.toContain("用户角色 A 正文");
  });

  it("已有会话摘要优先读冻结快照；没有快照时按默认配置给出可辨识的默认口径", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const key = "agent:rui-rp:qqbot:default:direct:peer-test";
    const before = effectiveRuiSession(root, options, key);
    expect(before.bound).toBe(false);
    expect(before.source).toBe("default");
    expect(before.snapshot.aiRole?.id).toBe("ai-b");
    expect(before.snapshot.userOc?.id).toBe("oc-b");
    expect(before.snapshot.worldbook.map((w) => w.id)).toEqual(["wb-1"]);
    expect(before.snapshot.extras?.presets.map((p) => p.id)).toEqual(["extra-1"]);
    expect(before.snapshot.files.map((f) => f.id).sort()).toEqual(["MEMORY.md", "USER.md"]);

    const prepared = buildRuiSnapshot(options, {
      aiRoleId: "ai-a",
      userOcId: "",
      worldbookIds: ["wb-2"],
      extraPresetIds: [],
      extraText: "",
      fileIds: ["projects/demo.md"],
      skillIds: ["skill-b"],
      toolIds: [],
      model: "deepseek/deepseek-flash",
    }, key);
    saveRuiSnapshotIfAbsent(root, key, prepared);
    const after = effectiveRuiSession(root, options, key);
    expect(after.bound).toBe(true);
    expect(after.source).toBe("stored");
    expect(after.snapshot.aiRole?.id).toBe("ai-a");
    expect(after.snapshot.userOc).toBeNull();
    expect(after.snapshot.worldbook.map((w) => w.id)).toEqual(["wb-2"]);
    expect(after.snapshot.extras).toBeNull();
    expect(after.snapshot.files.map((f) => f.id)).toEqual(["projects/demo.md"]);
    expect(after.snapshot.skills.map((s) => s.id)).toEqual(["skill-b"]);
  });

  it("旧版 v1 单角色卡快照继续可读可显示，不被静默改写", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const key = "agent:rui-rp:qqbot:default:direct:legacy-peer";
    const legacy = {
      version: 1,
      sessionKey: key,
      createdAt: "2026-12-27T13:00:00.000Z",
      source: "prepared",
      agentId: "rui-rp",
      model: "deepseek/deepseek-flash",
      fixed: options.fixed,
      roleCard: {
        id: "legacy-card",
        label: "旧版混合卡",
        source: "workspace-rui-rp/cards/old.md",
        content: "旧角色卡正文（兼容验证）",
        chars: 13,
        tok: roughTokens("旧角色卡正文（兼容验证）"),
      },
      files: [],
      skills: [],
      tools: [],
      summary: {
        roleCard: { id: "legacy-card", label: "旧版混合卡", source: "workspace-rui-rp/cards/old.md", tok: 4 },
        fixed: options.fixed.map((f) => ({ id: f.id, label: f.label, source: f.source, tok: f.tok })),
        files: [],
        skills: [],
        tools: [],
        totalTok: 123,
        estimated: true,
        note: "旧快照说明",
      },
    };
    const storeFile = path.join(root, "rui-rp", "sessions.json");
    fs.writeFileSync(storeFile, JSON.stringify({ version: 1, sessions: { [key]: legacy } }, null, 2), "utf8");

    const stored = getRuiSnapshot(root, key);
    expect(stored?.roleCard?.content).toBe("旧角色卡正文（兼容验证）");
    expect(stored?.aiRole).toBeUndefined();

    const eff = effectiveRuiSession(root, options, key);
    expect(eff.bound).toBe(true);
    expect(eff.source).toBe("stored");
    expect(eff.snapshot.legacy).toBe(true);
    expect(eff.snapshot.aiRole?.id).toBe("legacy-card");
    expect(eff.snapshot.userOc).toBeNull();
    expect(eff.snapshot.worldbook).toEqual([]);
    expect(eff.snapshot.extras).toBeNull();
    expect(eff.snapshot.summary.aiRole?.id).toBe("legacy-card");
    expect(eff.snapshot.summary.totalTok).toBe(123);
    expect(JSON.stringify(eff.snapshot)).not.toContain("旧角色卡正文（兼容验证）");

    // 原快照文件必须保持 v1 与 roleCard 字段不变（不静默迁移）
    const raw = JSON.parse(fs.readFileSync(storeFile, "utf8"));
    expect(raw.sessions[key].version).toBe(1);
    expect(raw.sessions[key].roleCard.content).toBe("旧角色卡正文（兼容验证）");
    expect(raw.sessions[key].aiRole).toBeUndefined();
  });

  it("旧版插件写出的无 summary 默认快照也能正常读取并兼容展示", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const key = "agent:rui-rp:qqbot:default:direct:legacy-plugin-peer";
    const legacy = {
      version: 1,
      sessionKey: key,
      createdAt: "2026-12-27T13:05:00.000Z",
      source: "default",
      agentId: "rui-rp",
      fixed: options.fixed,
      roleCard: {
        id: "rp-rui-mio-adult-au",
        label: "旧版混合卡",
        source: "workspace-rui-rp/cards/rp-rui-mio-adult-au.md",
        content: "旧插件默认快照的角色卡正文",
      },
      files: [],
      skills: [],
      tools: [],
    };
    const storeFile = path.join(root, "rui-rp", "sessions.json");
    fs.writeFileSync(storeFile, JSON.stringify({ version: 1, sessions: { [key]: legacy } }, null, 2), "utf8");

    const stored = getRuiSnapshot(root, key);
    expect(stored?.roleCard?.id).toBe("rp-rui-mio-adult-au");
    const eff = effectiveRuiSession(root, options, key);
    expect(eff.bound).toBe(true);
    expect(eff.source).toBe("stored");
    expect(eff.snapshot.legacy).toBe(true);
    expect(eff.snapshot.aiRole?.id).toBe("rp-rui-mio-adult-au");
    expect(eff.snapshot.model).toBe("");
    expect(eff.snapshot.summary.aiRole?.tok).toBeGreaterThan(0);
    expect(eff.snapshot.summary.totalTok).toBeGreaterThan(0);
    expect(JSON.stringify(eff.snapshot)).not.toContain("旧插件默认快照的角色卡正文");
    // 文件保持原样，不被补写 summary 或迁移字段
    const raw = JSON.parse(fs.readFileSync(storeFile, "utf8"));
    expect(raw.sessions[key].summary).toBeUndefined();
    expect(raw.sessions[key].roleCard.id).toBe("rp-rui-mio-adult-au");
  });

  it("总量上限按层级顺序截断，后续内容不硬塞且 token 估算与快照一致", () => {
    const { root, openclawCfg } = makeFixture({ itemMaxChars: 5000, totalMaxChars: 10 });
    const options = buildRuiOptions(root, openclawCfg);
    const snapshot = buildRuiSnapshot(options, {
      aiRoleId: "ai-a",
      userOcId: "oc-b",
      worldbookIds: ["wb-1"],
      extraPresetIds: ["extra-1"],
      extraText: "本局补充",
      fileIds: ["USER.md"],
      skillIds: ["skill-a"],
      toolIds: ["session_status"],
      model: "deepseek/deepseek-flash",
    }, "agent:rui-rp:dashboard:budget");

    expect(snapshot.aiRole?.content.length).toBeLessThanOrEqual(10);
    expect(snapshot.userOc).toBeNull();
    expect(snapshot.worldbook).toEqual([]);
    expect(snapshot.extras).toBeNull();
    expect(snapshot.files).toEqual([]);
    expect(snapshot.skills).toEqual([]);
    const fixedTok = options.fixed.reduce((n, f) => n + f.tok, 0);
    const toolTok = options.tools.find((t) => t.id === "session_status")?.tok ?? 0;
    expect(snapshot.summary.totalTok).toBe(fixedTok + (snapshot.aiRole?.tok ?? 0) + toolTok);
  });
});
