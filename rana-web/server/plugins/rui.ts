// Rui RP 上下文准备与冻结快照接口（仅本机回环，由 defineRanaPlugin 统一守卫）
// GET  /__rana/rui/options          可选角色卡/资料/记忆/技能/工具/模型 + 默认勾选
// GET  /__rana/rui/session?key=...  已有会话实际上下文摘要（冻结快照，缺省回退默认口径）
// POST /__rana/rui/session/bind     新会话创建后绑定一次准备选择（已有快照永不覆盖）
import { defineRanaPlugin } from "../lib/rana-plugin";
import { isLoopback, json, readBody } from "../lib/http";
import { STATE_HOME } from "../lib/paths";
import { readFullConfig } from "../lib/config";
import {
  buildRuiOptions,
  buildRuiSnapshot,
  effectiveRuiSession,
  publicSnapshot,
  saveRuiSnapshotIfAbsent,
  type RuiSelection,
} from "../lib/rui-context";

const AGENT_PREFIX = "agent:rui-rp:";

type Req = { method?: string; url?: string; socket?: { remoteAddress?: string }; headers?: Record<string, unknown>; on?: (ev: string, cb: (c?: string) => void) => void };
type Res = { setHeader: (k: string, v: string) => void; statusCode: number; end: (s: string) => void };

const readSelectionBody = async (req: Req): Promise<{ key: string; selection: RuiSelection }> => {
  const raw = await readBody(req as { on: (ev: string, cb: (c?: string) => void) => void });
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error("请求体不是合法 JSON");
  }
  const key = typeof parsed.sessionKey === "string" ? parsed.sessionKey.trim() : "";
  if (!key || key.length > 256 || !key.startsWith(AGENT_PREFIX)) throw new Error("会话 key 不合法（必须是 rui-rp 会话）");
  const selection = (parsed.selection && typeof parsed.selection === "object" ? parsed.selection : {}) as RuiSelection;
  return { key, selection };
};

export function ranaRuiMiddleware() {
  const optionsHandler = (req: Req, res: Res) => {
    if (req.method !== "GET") return json(res, 405, { error: "method not allowed" });
    if (!isLoopback(req)) return json(res, 403, { error: "仅本机可查询" });
    try {
      const options = buildRuiOptions(STATE_HOME, readFullConfig());
      json(res, 200, { ok: true, ...options });
    } catch (e) {
      json(res, 500, { ok: false, error: (e as Error).message });
    }
  };

  const sessionHandler = (req: Req, res: Res) => {
    if (req.method !== "GET") return json(res, 405, { error: "method not allowed" });
    if (!isLoopback(req)) return json(res, 403, { error: "仅本机可查询" });
    const u = new URL(req.url ?? "/", "http://localhost");
    const key = (u.searchParams.get("key") ?? "").trim();
    if (!key || key.length > 256 || !key.startsWith(AGENT_PREFIX)) return json(res, 400, { ok: false, error: "会话 key 不合法" });
    try {
      const options = buildRuiOptions(STATE_HOME, readFullConfig());
      const eff = effectiveRuiSession(STATE_HOME, options, key);
      json(res, 200, { ok: true, key, bound: eff.bound, source: eff.source, snapshot: eff.snapshot });
    } catch (e) {
      json(res, 500, { ok: false, error: (e as Error).message });
    }
  };

  const bindHandler = async (req: Req, res: Res) => {
    if (req.method !== "POST") return json(res, 405, { error: "method not allowed" });
    if (!isLoopback(req)) return json(res, 403, { error: "仅本机可操作" });
    try {
      const { key, selection } = await readSelectionBody(req);
      const options = buildRuiOptions(STATE_HOME, readFullConfig());
      const snapshot = buildRuiSnapshot(options, selection, key, "prepared");
      const saved = saveRuiSnapshotIfAbsent(STATE_HOME, key, snapshot);
      if (!saved.written) {
        return json(res, 409, {
          ok: false,
          error: "该会话已经绑定过上下文快照，不会静默改写",
          bound: true,
          snapshot: publicSnapshot(saved.existing as NonNullable<typeof saved.existing>),
        });
      }
      json(res, 200, { ok: true, bound: true, snapshot: publicSnapshot(snapshot) });
    } catch (e) {
      json(res, 400, { ok: false, error: (e as Error).message });
    }
  };

  return defineRanaPlugin({
    name: "rana-rui",
    routes: {
      "/__rana/rui/options": optionsHandler,
      "/__rana/rui/session/bind": bindHandler,
      "/__rana/rui/session": sessionHandler,
    },
  });
}
