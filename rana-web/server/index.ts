import type { Plugin } from "vite";
import { ranaGate } from "./plugins/gate";
import { ranaProviderConfigMiddleware } from "./plugins/provider-config";
import { ranaSysStatusMiddleware } from "./plugins/sys-status";
import { ranaAvatarMiddleware } from "./plugins/avatar";
import { ranaNewsMiddleware } from "./plugins/news";
import { ranaStudyMiddleware } from "./plugins/study";
import { ranaEventsMiddleware } from "./plugins/events";
import { ranaBangumiMiddleware } from "./plugins/bangumi";
import { ranaLifeMiddleware } from "./plugins/life";
import { ranaFateMiddleware } from "./plugins/fate";
import { ranaModelParamsMiddleware } from "./plugins/model-params";
import { ranaModelTestMiddleware } from "./plugins/model-test";
import { ranaAgentInfoMiddleware } from "./plugins/agent-info";
import { ranaQqProfileMiddleware } from "./plugins/qq-profile";
import { ranaQqSidecarMiddleware } from "./plugins/qq-sidecar";
import { ranaDevConfig } from "./plugins/dev-config";
import { ranaAgentsMiddleware } from "./plugins/agents";
import { ranaSessionsCleanupMiddleware } from "./plugins/sessions-cleanup";
import { ranaContextMiddleware } from "./plugins/context";
import { ranaApprovalsMiddleware } from "./plugins/approvals";
import { ranaMemoryMiddleware } from "./plugins/memory";
import { ranaPersonGraphMiddleware } from "./plugins/person-graph";
import { ranaTrajectoryMiddleware } from "./plugins/trajectory";
import { ranaSessionEditMiddleware } from "./plugins/session-edit";
import { ranaUsageMiddleware } from "./plugins/usage";
import { bridgeSyncMiddleware } from "./plugins/bridge-sync";
import { cloudSyncMiddleware } from "./plugins/cloud-sync";
import { ranaPetConsoleMiddleware } from "./plugins/pet-console";
import { ranaRuiMiddleware } from "./plugins/rui";

/** 按原有顺序装配全部 /__rana 中间件（react() 由 vite.config.ts 自行前置）。 */
export function buildServerPlugins(): Plugin[] {
  return [
    // 门禁最前置：全量 HTTP 请求（含 /gateway 代理）先过门，再进业务中间件
    ranaGate(),
    ranaDevConfig(),
    ranaAgentsMiddleware(),
    ranaProviderConfigMiddleware(),
    ranaSysStatusMiddleware(),
    ranaAvatarMiddleware(),
    ranaNewsMiddleware(),
    ranaStudyMiddleware(),
    ranaEventsMiddleware(),
    ranaBangumiMiddleware(),
    ranaLifeMiddleware(),
    ranaFateMiddleware(),
    ranaAgentInfoMiddleware(),
    ranaQqProfileMiddleware(),
    ranaQqSidecarMiddleware(),
    ranaModelTestMiddleware(),
    ranaModelParamsMiddleware(),
    ranaSessionsCleanupMiddleware(),
    ranaApprovalsMiddleware(),
    ranaContextMiddleware(),
    ranaMemoryMiddleware(),
    ranaPersonGraphMiddleware(),
    ranaTrajectoryMiddleware(),
    ranaSessionEditMiddleware(),
    ranaUsageMiddleware(),
    bridgeSyncMiddleware(),
    cloudSyncMiddleware(),
    ranaPetConsoleMiddleware(),
    ranaRuiMiddleware(),
  ];
}
