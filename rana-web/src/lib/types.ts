export interface UsageInfo {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  contextTokens?: number;
  estimatedCostUsd?: number;
}

/** 消息附件（展示用）：图片有本地预览时带 dataUrl，历史回放的附件可能只有名字 */
export interface ChatAttachment {
  name: string;
  mimeType?: string;
  kind: "image" | "file";
  /** 图片预览（dataURL）；仅发送时的本地消息有，历史消息一般没有 */
  dataUrl?: string;
}

/** 发往网关 chat.send 的附件（content 为 base64，不带 data: 前缀） */
export interface OutgoingAttachment {
  fileName: string;
  mimeType: string;
  content: string;
  type: "image" | "file";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  ts: number;
  streaming?: boolean;
  usage?: UsageInfo;
  model?: string;
  error?: string;
  /** 运行阶段（chat 事件 state=status 的 phase），仅流式期间有意义 */
  status?: string;
  attachments?: ChatAttachment[];
  /** 原生思考块（会话库 content 里的 thinking/reasoning 块，历史加载/落库事件时提取；内联 <think> 仍由 splitReasoning 现场拆） */
  reasoning?: string;
  /** 转录记录号（__openclaw.seq，1 基升序，「加载更早」的翻页锚点；本地乐观消息没有） */
  seq?: number;
  /** 程序以系统来源（provenance.kind = internal_system）注入的唤醒指令行：前端渲染成居中系统提示行，不渲染成主人气泡 */
  systemNote?: boolean;
}

export interface SessionRow {
  key: string;
  title?: string;
  updatedAt?: number;
  model?: string;
  /** 会话当前模型所属 provider（服务端 modelProvider 字段，model 本身是裸名） */
  modelProvider?: string;
  /** 会话当前思考档位（服务端 thinkingLevel 有效值：off/minimal/low/medium/high/xhigh/adaptive/max/ultra，随模型 clamp），拉条显示与切档用 */
  thinkingLevel?: string;
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  contextTokens?: number;
  estimatedCostUsd?: number;
  hasActiveRun?: boolean;
  /** 服务端持久化标识：归档（lifecycle patch）时作乐观锁 expectedSessionId */
  sessionId?: string;
  /** agent 主会话（服务端禁止删除/归档） */
  isMain?: boolean;
  /** 会话所属智能体（main / rana-rp…），右侧面板的技能清单跟着它切换 */
  agentId?: string;
}

export interface ModelInfo {
  id: string;
  name?: string;
  contextWindow?: number;
  alias?: string;
  provider?: string;
  /** 思考型模型标记 + 服务端目录给的思考档位选项（随模型自动适配） */
  reasoning?: boolean;
  thinkingLevels?: Array<{ id: string; label: string }>;
}

export type ConnState = "connecting" | "connected" | "error" | "closed";

/** 顶部导航的页面视图 */
export type AppView = "chat" | "rui" | "sys" | "pet" | "cron" | "approvals" | "news" | "planning" | "bangumi" | "apps" | "groups" | "qq" | "memory" | "trace" | "usage";

/** 规划页内部的子页签（总览 / 日历 / 课表 / 待办 / 内容库） */
export type PlanningTab = "overview" | "calendar" | "schedule" | "goals" | "library";

/** 顶部导航页签（单一来源：TopNav 渲染与 store 的 ALL_VIEWS 校验都引用这份，新增页签只改这里） */
export const NAV_TABS: Array<{ id: AppView; label: string }> = [
  { id: "chat", label: "💬 会话" },
  { id: "rui", label: "🌸 Rui RP" },
  { id: "sys", label: "💠 Rana 的状态" },
  { id: "pet", label: "🐾 桌宠" },
  { id: "cron", label: "⏰ 定时任务" },
  { id: "approvals", label: "🛡 审批" },
  { id: "news", label: "📰 早报" },
  { id: "planning", label: "🗺 规划" },
  { id: "bangumi", label: "📺 追番" },
  { id: "apps", label: "🧰 程序" },
  { id: "groups", label: "👥 群画像" },
  { id: "qq", label: "🐧 QQ 陪伴" },
  { id: "memory", label: "🧠 记忆" },
  { id: "trace", label: "🔍 过程" },
  { id: "usage", label: "📊 用量" },
];

/** 外观设置（持久化在 localStorage） */
export interface ThemeSettings {
  /** 主题强调色（绿/粉/蓝…），驱动按钮、气泡、进度条等 */
  accent: string;
  /** 背景图片（dataURL 或 URL），空串表示未启用 */
  bgImage: string;
  /** 背景图片不透明度 0-1 */
  bgOpacity: number;
  /** 浅色 / 夜间模式 */
  mode: "light" | "dark";
  /** 最近使用的自定义颜色（非预设），最新在前，最多 8 个 */
  accentHistory: string[];
  /** 乐奈头像 URL（/__rana/avatar?…，空串=手绘默认脸）；带时间戳参数防缓存 */
  avatarUrl?: string;
  /** 聊天字体缩放 0.85~1.6（只放大消息气泡/代码块/思考块/输入框，代替浏览器整页缩放） */
  fontScale?: number;
}

/** 模型 id 归一化：去掉 provider 前缀（aliyun-maas/qwen3.8-flash → qwen3.8-flash） */
export function modelSuffix(id?: string): string {
  if (!id) return "";
  return id.split("/").pop() ?? id;
}

/** 选择器条目 → 服务端可解析的模型引用（provider 已知时带前缀；裸名会落到 agent 默认 provider） */
export function modelRef(m: { id: string; provider?: string }): string {
  return m.provider ? `${m.provider}/${m.id}` : m.id;
}

/** 会话当前模型是否指向该条目：provider 与裸名都比，缺一侧时退回裸名比较 */
export function isSameModel(
  currentModel: string | undefined,
  currentProvider: string | undefined,
  m: { id: string; provider?: string },
): boolean {
  if (!currentModel) return false;
  if (modelSuffix(currentModel) !== modelSuffix(m.id)) return false;
  return !currentProvider || !m.provider || currentProvider === m.provider;
}

