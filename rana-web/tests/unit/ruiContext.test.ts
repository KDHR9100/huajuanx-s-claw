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

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rui-context-test-"));
  tmpRoots.push(root);
  const write = (rel: string, text: string) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, "utf8");
  };
  write("rui-rp/config.json", JSON.stringify({
    agentId: "rui-rp",
    defaultModel: "deepseek/deepseek-flash",
    fixedFiles: [
      { id: "platform", label: "平台规则", file: "workspace-rui-rp/PLATFORM-RULES.md" },
      { id: "rui-setting", label: "Rui 设定", file: "workspace-rui-rp/RUI-RP-SETTING.md" },
    ],
    roleCardDir: "workspace/personal",
    roleCards: [
      { id: "card-a", label: "角色卡 A", file: "card-a.md" },
      { id: "card-b", label: "角色卡 B", file: "card-b.md" },
    ],
    qqDefaultRoleCard: "card-b",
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
    limits: { itemMaxChars: 5000, totalMaxChars: 6000 },
  }, null, 2));
  write("workspace-rui-rp/PLATFORM-RULES.md", "平台固定规则");
  write("workspace-rui-rp/RUI-RP-SETTING.md", "Rui RP 固定设定");
  write("workspace/personal/card-a.md", "角色卡 A 正文");
  write("workspace/personal/card-b.md", "角色卡 B 正文");
  write("workspace/personal/unlisted.md", "不应出现在候选中的角色卡");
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

describe("Rui RP 上下文准备与冻结快照", () => {
  it("候选按类别返回，且只暴露配置白名单里的角色卡", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    expect(options.agentId).toBe("rui-rp");
    expect(options.defaultModel).toBe("deepseek/deepseek-flash");
    expect(options.fixed.map((f) => f.label)).toEqual(["平台规则", "Rui 设定"]);
    expect(options.roleCards.map((r) => r.id)).toEqual(["card-a", "card-b"]);
    expect(options.roleCards.some((r) => r.content.includes("未列出"))).toBe(false);
    expect(options.files.filter((f) => f.group === "docs").map((f) => f.id)).toEqual(["USER.md", "projects/demo.md"]);
    expect(options.files.filter((f) => f.group === "memory").map((f) => f.id)).toEqual(["MEMORY.md", "memory/2026-12-27.md"]);
    expect(options.files.filter((f) => f.default).map((f) => f.id).sort()).toEqual(["MEMORY.md", "USER.md"]);
    expect(options.files.every((f) => f.tok === roughTokens(f.content))).toBe(true);
    expect(options.skills.map((s) => s.id)).toEqual(["skill-a", "skill-b"]);
    expect(options.tools.map((t) => t.id)).toEqual(["session_status", "memory_search"]);
    expect(options.tools.find((t) => t.default)?.id).toBe("session_status");
    expect(options.models.map((m) => m.id)).toContain("deepseek/deepseek-flash");
    // 服务端不传公开角色卡之外的私有文件
    expect(options.roleCards.some((r) => r.source.includes("unlisted.md"))).toBe(false);
  });

  it("角色卡必选且不可取消；不存在的文件/技能/工具/模型会被拒绝", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    expect(() => normalizeRuiSelection(options, { fileIds: [], skillIds: [], toolIds: [] })).toThrow(/角色卡/);
    expect(() => normalizeRuiSelection(options, { roleCardId: "missing" })).toThrow(/角色卡/);
    expect(() => normalizeRuiSelection(options, { roleCardId: "card-a", fileIds: ["../secret.md"] })).toThrow(/文件上下文/);
    expect(() => normalizeRuiSelection(options, { roleCardId: "card-a", toolIds: ["exec"] })).toThrow(/工具/);
    expect(() => normalizeRuiSelection(options, { roleCardId: "card-a", model: "deepseek/unknown" })).toThrow(/模型/);
    expect(() => normalizeRuiSelection(options, { roleCardId: "card-a" })).not.toThrow();
  });

  it("快照内容严格等于勾选项：未选文件、技能、工具不进入快照", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const snapshot = buildRuiSnapshot(options, {
      roleCardId: "card-b",
      fileIds: ["USER.md"],
      skillIds: ["skill-a"],
      toolIds: [],
      model: "deepseek/deepseek-flash",
    }, "agent:rui-rp:dashboard:test-1");
    expect(snapshot.roleCard?.content).toContain("角色卡 B 正文");
    expect(snapshot.files.map((f) => f.id)).toEqual(["USER.md"]);
    expect(snapshot.skills.map((s) => s.id)).toEqual(["skill-a"]);
    expect(snapshot.tools).toEqual([]);
    expect(snapshot.summary.roleCard?.id).toBe("card-b");
    expect(snapshot.summary.files.map((f) => f.id)).toEqual(["USER.md"]);
    expect(snapshot.summary.files.some((f) => f.id === "MEMORY.md")).toBe(false);
    expect(snapshot.summary.skills.map((s) => s.id)).toEqual(["skill-a"]);
    expect(snapshot.summary.tools).toEqual([]);
    expect(snapshot.summary.totalTok).toBeGreaterThan(0);
    expect(snapshot.source).toBe("prepared");
  });

  it("已保存的快照不会被新默认值或重复绑定覆盖", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const key = "agent:rui-rp:dashboard:test-freeze";
    const first = buildRuiSnapshot(options, {
      roleCardId: "card-a",
      fileIds: [],
      skillIds: [],
      toolIds: ["session_status"],
      model: "deepseek/deepseek-flash",
    }, key);
    expect(saveRuiSnapshotIfAbsent(root, key, first).written).toBe(true);

    // 模拟之后默认勾选变了，再尝试绑定旧会话：必须拒绝覆盖，并保留原选择
    const changed = { ...options, defaults: { ...options.defaults, roleCardId: "card-b", fileIds: ["MEMORY.md"] } };
    const second = buildRuiSnapshot(changed, defaultRuiSelection(changed), key);
    const again = saveRuiSnapshotIfAbsent(root, key, second);
    expect(again.written).toBe(false);
    const stored = getRuiSnapshot(root, key);
    expect(stored?.roleCard?.id).toBe("card-a");
    expect(stored?.files).toEqual([]);
    expect(stored?.tools.map((t) => t.id)).toEqual(["session_status"]);
    expect(readRuiSessionStore(root).sessions[key]?.summary.roleCard?.id).toBe("card-a");
  });

  it("已有会话摘要优先读冻结快照；没有快照时按默认配置给出可辨识的默认口径", () => {
    const { root, openclawCfg } = makeFixture();
    const options = buildRuiOptions(root, openclawCfg);
    const key = "agent:rui-rp:qqbot:default:direct:peer-test";
    const before = effectiveRuiSession(root, options, key);
    expect(before.bound).toBe(false);
    expect(before.source).toBe("default");
    expect(before.snapshot.roleCard?.id).toBe("card-b"); // QQ 默认角色卡
    expect(before.snapshot.files.map((f) => f.id).sort()).toEqual(["MEMORY.md", "USER.md"]);

    const prepared = buildRuiSnapshot(options, {
      roleCardId: "card-a",
      fileIds: ["projects/demo.md"],
      skillIds: ["skill-b"],
      toolIds: [],
      model: "deepseek/deepseek-flash",
    }, key);
    saveRuiSnapshotIfAbsent(root, key, prepared);
    const after = effectiveRuiSession(root, options, key);
    expect(after.bound).toBe(true);
    expect(after.source).toBe("stored");
    expect(after.snapshot.roleCard?.id).toBe("card-a");
    expect(after.snapshot.files.map((f) => f.id)).toEqual(["projects/demo.md"]);
    expect(after.snapshot.skills.map((s) => s.id)).toEqual(["skill-b"]);
  });

  it("目录即导入：自动扫描 cards/fixed/docs 里的 md，忽略 README 与非 md", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "rui-folders-test-"));
    tmpRoots.push(root);
    const write = (rel: string, text: string) => {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, "utf8");
    };
    write("rui-rp/config.json", JSON.stringify({
      agentId: "rui-rp",
      defaultModel: "deepseek/deepseek-flash",
      folders: {
        roleCards: "workspace-rui-rp/cards",
        fixed: "workspace-rui-rp/fixed",
        docs: "workspace-rui-rp/docs",
      },
      qqDefaultRoleCard: "second-card",
      limits: { itemMaxChars: 5000, totalMaxChars: 20000 },
    }));
    write("workspace-rui-rp/cards/first-card.md", "# 第一张卡\n角色卡一正文");
    write("workspace-rui-rp/cards/second-card.md", "# 第二张卡标题\n角色卡二正文");
    write("workspace-rui-rp/cards/README.md", "# 说明文档，不应成为角色卡");
    write("workspace-rui-rp/cards/_draft.md", "# 草稿，应被忽略");
    write("workspace-rui-rp/fixed/PLATFORM.md", "# 平台底线\n平台规则正文");
    write("workspace-rui-rp/fixed/STYLE.md", "没有标题的设定正文");
    write("workspace-rui-rp/fixed/README.md", "说明不应固定注入");
    write("workspace-rui-rp/fixed/note.txt", "非 md 忽略");
    write("workspace-rui-rp/docs/setting-a.md", "# 设定 A\n可勾选设定");
    write("workspace-rui-rp/docs/README.md", "说明不应出现在资料里");

    const options = buildRuiOptions(root, undefined);
    expect(options.roleCards.map((r) => r.id)).toEqual(["first-card", "second-card"]);
    expect(options.roleCards.map((r) => r.label)).toEqual(["第一张卡", "第二张卡标题"]);
    expect(options.roleCards[0].source).toBe("workspace-rui-rp/cards/first-card.md");
    expect(options.fixed.map((f) => f.label)).toEqual(["平台底线", "STYLE"]);
    expect(options.fixed.map((f) => f.source)).toEqual([
      "workspace-rui-rp/fixed/PLATFORM.md",
      "workspace-rui-rp/fixed/STYLE.md",
    ]);
    const docs = options.files.filter((f) => f.group === "docs");
    expect(docs.map((f) => f.id)).toEqual(["rui-docs/setting-a"]);
    expect(docs[0].label).toBe("设定 A（setting-a.md）");
    expect(docs[0].default).toBe(false);
    expect(options.defaults.roleCardId).toBe("second-card");
    // 未勾选时不会进入快照
    const snap = buildRuiSnapshot(options, normalizeRuiSelection(options, { roleCardId: "first-card" }), "agent:rui-rp:dashboard:folders");
    expect(snap.files.some((f) => f.id === "rui-docs/setting-a")).toBe(false);
  });

  it("总量上限会截断超长可选内容并更新 token 估算", () => {
    const { root, openclawCfg } = makeFixture();
    const configFile = path.join(root, "rui-rp", "config.json");
    const cfg = JSON.parse(fs.readFileSync(configFile, "utf8"));
    cfg.limits = { itemMaxChars: 5000, totalMaxChars: 5 };
    fs.writeFileSync(configFile, JSON.stringify(cfg), "utf8");
    const options = buildRuiOptions(root, openclawCfg);
    const snapshot = buildRuiSnapshot(options, {
      roleCardId: "card-a",
      fileIds: ["USER.md"],
      skillIds: ["skill-a"],
      toolIds: [],
      model: "deepseek/deepseek-flash",
    }, "agent:rui-rp:dashboard:budget");
    expect(snapshot.files).toHaveLength(1);
    expect(snapshot.files[0].content.length).toBeLessThanOrEqual(5);
    expect(snapshot.skills).toEqual([]); // 预算被文件用完，后续未选内容不硬塞
    expect(snapshot.summary.totalTok).toBeGreaterThan(0);
  });
});
