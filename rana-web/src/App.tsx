import { useEffect, type ReactNode } from "react";
import { gateway } from "./lib/gateway";
import { useAppStore } from "./store/useAppStore";
import { applySettings } from "./lib/theme";
import { startStudyNotifier } from "./lib/studyNotify";
import Room from "./components/Room";
import TopNav from "./components/TopNav";
import Sidebar from "./components/Sidebar";
import Topbar from "./components/Topbar";
import ChatStream from "./components/ChatStream";
import Composer from "./components/Composer";
import UsagePanel from "./components/UsagePanel";
import SysPage from "./components/SysPage";
import PetPage from "./components/PetPage";
import CronPage from "./components/CronPage";
import ApprovalsPage from "./components/ApprovalsPage";
import NewsPage from "./components/NewsPage";
import PlanningPage from "./components/PlanningPage";
import BangumiPage from "./components/BangumiPage";
import AppsPage from "./components/AppsPage";
import GroupsPage from "./components/GroupsPage";
import QqSidecarPage from "./components/QqSidecarPage";
import MemoryPage from "./components/MemoryPage";
import TracePage from "./components/TracePage";
import UsagePage from "./components/UsagePage";
import RuiPage from "./components/RuiPage";
import ErrorBoundary from "./components/ErrorBoundary";
import SettingsModal from "./components/SettingsModal";
import LmStudioModal from "./components/LmStudioModal";
import { HOST_IS_WINDOWS } from "./lib/platform";
import CloudConfigModal from "./components/CloudConfigModal";
import SystemCleanupModal from "./components/SystemCleanupModal";
import CommandPalette from "./components/CommandPalette";

// 页面级兜底：单页渲染崩了只挂那一页，导航与其余页面照常
const page = (label: string, node: ReactNode) => <ErrorBoundary label={label}>{node}</ErrorBoundary>;

export default function App() {
  const connError = useAppStore((s) => s.connError);
  const view = useAppStore((s) => s.view);
  const panelOpen = useAppStore((s) => s.panelOpen);

  useEffect(() => {
    applySettings(useAppStore.getState().settings);
    void gateway.connect();
  }, []);

  // 学习计划到点弹窗提醒：开哪个页面都有效（权限/开关在课程表页控制）
  useEffect(() => startStudyNotifier(), []);

  // 待审数角标：全局 30 秒轻量轮询（卡有 15 分钟寿命，30 秒粒度足够及时；失败静默不惊动）
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch("/__rana/approvals");
        const data = (await res.json()) as { pending?: unknown[] };
        if (!stop) useAppStore.getState().setApprovalsPending(data.pending?.length ?? 0);
      } catch {
        /* 中间件暂不可用（vite 重启窗口等），下轮再说 */
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 30_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  // 断线横幅：错误信息 +「重新连接」按钮（点击立即重试并重置退避）；所有页签分支共用
  const connBanner = connError ? (
    <div className="err-banner">
      ⚠ {connError}
      <button className="conn-retry-btn" onClick={() => gateway.reconnectNow()}>重新连接</button>
    </div>
  ) : null;

  return (
    <>
      {/* 自定义背景图层（用户上传背景图时显示；同时房间场景让位） */}
      <div className="bg-layer" aria-hidden />
      {/* 她的房间背景层（设置自定义背景图时让位） */}
      <Room />
      <div className="shell">
        <TopNav />
        <div className="pages">
          {view === "chat" && (
            <div className={`app${panelOpen ? "" : " panel-closed"}`}>
              <Sidebar />
              <main className="main">
                <Topbar />
                {connBanner}
                {page("会话", <><ChatStream /><Composer /></>)}
              </main>
              {panelOpen && <UsagePanel />}
            </div>
          )}
          {view === "rui" && (
            <main className="main">
              {connBanner}
              {page("Rui RP", <RuiPage />)}
            </main>
          )}
          {view === "sys" && (
            <main className="main">
              {connBanner}
              {page("Rana 的状态", <SysPage />)}
            </main>
          )}
          {view === "pet" && (
            <main className="main">
              {connBanner}
              {page("桌宠", <PetPage />)}
            </main>
          )}
          {view === "cron" && (
            <main className="main">
              {connBanner}
              {page("定时任务", <CronPage />)}
            </main>
          )}
          {view === "approvals" && (
            <main className="main">
              {connBanner}
              {page("审批", <ApprovalsPage />)}
            </main>
          )}
          {view === "news" && (
            <main className="main">
              {connBanner}
              {page("早报", <NewsPage />)}
            </main>
          )}
          {view === "planning" && (
            <main className="main">
              {connBanner}
              {page("规划", <PlanningPage />)}
            </main>
          )}
          {view === "bangumi" && (
            <main className="main">
              {connBanner}
              {page("追番", <BangumiPage />)}
            </main>
          )}
          {view === "apps" && (
            <main className="main">
              {connBanner}
              {page("程序", <AppsPage />)}
            </main>
          )}
          {view === "groups" && (
            <main className="main">
              {connBanner}
              {page("群画像", <GroupsPage />)}
            </main>
          )}
          {view === "qq" && (
            <main className="main">
              {connBanner}
              {page("QQ 陪伴", <QqSidecarPage />)}
            </main>
          )}
          {view === "memory" && (
            <main className="main">
              {connBanner}
              {page("记忆", <MemoryPage />)}
            </main>
          )}
          {view === "trace" && (
            <main className="main">
              {connBanner}
              {page("过程", <TracePage />)}
            </main>
          )}
          {view === "usage" && (
            <main className="main">
              {connBanner}
              {page("用量", <UsagePage />)}
            </main>
          )}
        </div>
      </div>
      <SettingsModal />
      {HOST_IS_WINDOWS && <LmStudioModal />}
      <CloudConfigModal />
      <SystemCleanupModal />
      <CommandPalette />
    </>
  );
}
