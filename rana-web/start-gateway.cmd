@echo off
rem Rana/OpenClaw gateway launcher wrapper.
rem Uses --tls-max-v1.2 flag (not NODE_OPTIONS) so respawned children inherit it.
rem Kept after the provider switch to dashscope; harmless there, still avoids
rem any TLS 1.3 post-quantum ClientHello issues on other endpoints.
rem ============================================================
rem Portable: all paths resolve relative to this script (%~dp0).
rem Optional machine-specific overrides: local-overrides.cmd in the same
rem directory (gitignored) runs first - it may set RANA_NODE (full path to
rem node.exe), OPENCLAW_STATE_DIR or OPENCLAW_MJS.
rem NOTE: keep this file ASCII-only. cmd.exe parses batch files in the system
rem codepage (GBK on zh-CN); UTF-8 Chinese comments break line parsing.
if exist "%~dp0local-overrides.cmd" call "%~dp0local-overrides.cmd"

rem ============================================================
rem Proxy for Gemini (Google API needs Clash 7897; domestic
rem providers are exempted via NO_PROXY and stay direct).
rem Clash down => only Gemini breaks, domestic providers unaffected.
rem ============================================================
set "HTTP_PROXY=http://127.0.0.1:7897"
set "HTTPS_PROXY=http://127.0.0.1:7897"
set "NO_PROXY=localhost,127.0.0.1,::1,open.bigmodel.cn,dashscope.aliyuncs.com,token-plan.cn-beijing.maas.aliyuncs.com,api.deepseek.com,api.z.ai,qq.com,weixin.qq.com,moegirl.org.cn"

rem State dir: env var wins, otherwise default to <repo>\.openclaw\.openclaw
if not defined OPENCLAW_STATE_DIR set "OPENCLAW_STATE_DIR=%~dp0..\..\.openclaw\.openclaw"

rem Node executable: PATH by default, override via RANA_NODE
if not defined RANA_NODE set "RANA_NODE=node"

rem openclaw.mjs entry: OPENCLAW_MJS override > auto-detect via npm root -g
if not defined OPENCLAW_MJS (
  for /f "usebackq delims=" %%i in (`npm root -g 2^>nul`) do set "OPENCLAW_MJS=%%i\openclaw\openclaw.mjs"
)
if not exist "%OPENCLAW_MJS%" (
  echo [start-gateway] openclaw.mjs not found: %OPENCLAW_MJS%
  echo [start-gateway] run setup.cmd in the repo root first.
  exit /b 1
)

rem Embedding watchdog: only when the config has a local LM Studio provider
rem (localhost:1234). Keeps exactly one qwen3-embedding instance, CPU-only.
rem Port-locked against multi-start. Log: %TEMP%\openclaw\embedding-watchdog.log
findstr /C:"localhost:1234" "%OPENCLAW_STATE_DIR%\openclaw.json" >nul 2>nul
if not errorlevel 1 start "" /B "%RANA_NODE%" "%~dp0..\tools\embedding-watchdog.mjs"

rem SSE fix proxy: the sillytraven relay never terminates SSE streams with
rem finish_reason/[DONE], and openclaw drops such replies as failed runs.
rem Started only when the rp-nsfw provider points at the proxy (port 18801).
rem Port-locked against multi-start. Log: %TEMP%\openclaw\sse-fix-proxy.log
rem See KNOWN-ISSUES.md entry 2026-09-25.
findstr /C:"127.0.0.1:18801" "%OPENCLAW_STATE_DIR%\openclaw.json" >nul 2>nul
if not errorlevel 1 start "" /B "%RANA_NODE%" "%~dp0..\tools\sse-fix-proxy.mjs"

rem QQ companion sidecar: only when a local config.json exists (it is
rem gitignored). Single-instance lock lives inside index.mjs, so calling
rem start-gateway twice will not produce duplicate QQ replies.
rem Logs: rana-web\qq-sidecar\state\sidecar.log
if exist "%~dp0qq-sidecar\config.json" start "" /B "%RANA_NODE%" "%~dp0qq-sidecar\index.mjs"

"%RANA_NODE%" --tls-max-v1.2 "%OPENCLAW_MJS%" gateway
