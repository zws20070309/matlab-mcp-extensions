# 0.16.2 升级验收报告（2026-11-28）

承接 [UPGRADE-0.16.0-REPORT.md](UPGRADE-0.16.0-REPORT.md)。本轮是**纯验收轮**：官方 0.16.1 / 0.16.2
没有工具代码改动，扩展层 **零代码修复**，全部工作是"接入 → 暴力实测 → issues 全量复测 → 文档与基线更新"。

## 官方两版改了什么（取证）

`git compare v0.16.0...v0.16.2`：共 5 个提交，改动文件全部落在 `go.mod`（Go 1.27.3 → 1.27.4）、
`Makefile`、本地化 README（es/ja/ko/zh-cn）与系统测试夹具。两个版本的官方发布说明均只有
"更新依赖以修复已知 CVE"。**`internal/` 下的工具源码零改动**——这给"预期行为一致"提供了源码级依据，
但 Go 运行时升级仍可能带来行为漂移，因此下面全部结论以实测为准。

## 接口层：零破坏

| 项 | 结果 |
|---|---|
| `tools/list` 逐字节比对 | **0/37 差异**（5 内置 + 32 扩展，与修复后注册表的 0.16.0 完全一致） |
| 代理 `--probe` 真实 exe | 37 工具可见、修补 1 处（`detect_matlab_toolboxes` 缺 `properties`，与 0.16.0 相同的已知缺陷）、幂等、exit 0 |
| 两注册表加载 | 服务器日志 `Loaded custom tools ... count=16` ×2，`Added tools to MCP SDK server count=37` |
| 二进制身份 | serverInfo 与日志均报 `github.com/matlab/matlab-mcp-server v0.16.2` |

注：升级前用旧基线文件比对曾报出 `enable_checkpoint`/`gpu_mc` 2 处 schema 差异，排查确认是**基线
文件过期**（拍摄于第 4/5 轮 schema 修复之前），用现役 0.16.0 + 当前注册表重抓后差异归零。

## 行为层：暴力实测，0 回归

### 35 用例主力电池（nodesktop，真实 exe × 真实 MATLAB）

**32/35 通过 + 3 个预期错误路径，与 0.16.0（修复后注册表）逐项对齐，0 回归。**

- 数值级核对全部一致：`get_variable` json 魔方矩阵、`file_op` 写读哈希 SHA-256 一致、
  `sl_build`/`sl_sim`/`sl_compare` 建模-仿真-比对链、`run_tests` 5/5、`check_code_tree` 树 lint 等。
- 3 个预期失败：求值错误用例（0.16 起返回 `isError`）、缺参脚本、`list_ui` 的
  `[list_ui:noFiguresNodesktop]`（nodesktop 诊断按设计给出两条补救路径）。
- `suite_run` 因宿主资源门禁（当时 2 个 MATLAB 在跑、空闲内存不足）按设计拒绝——这是工具自身的
  保护行为，不是缺陷。

### checkpoint 两用例的"差异"是修复生效的确认

旧基线里 `enable_checkpoint` 开/关两用例是第 4 轮修复前的 P1 失败
（`type: 10 has type "string", want "number"`）。本轮在 **0.16.2 上通过**，并在**现役 0.16.0 +
修复后注册表**上补跑同样通过、输出逐字一致——两版本行为对齐，第 4 轮修复继续有效。

### 补充覆盖：异步作业 / 扫描 / 双取消 / GPU 采样（12/12）

| 用例 | 结果 |
|---|---|
| `submit_job`（sq_fn([3])） | 受理 → `job_status` 到 `finished`，`done.json` 结果 = 9 |
| `submit_sweep`（[[1],[2],[3]]） | 受理 → `sweep_status` 三例平方 1/4/9 |
| `eval_async` 慢任务 → `cancel_job` | `queued → cancelled`，`parallel:job:UserCancellation` |
| `submit_sweep` 慢版 → `cancel_sweep` | `running → cancelled`，状态可查 |
| `gpu_mc`（u²，N=1e6，seed=42） | mean = **0.333102** ≈ 1/3，真 GPU（RTX 5060 Laptop）执行 |

### 图形与会话：desktop 模式 13/13

图形跨调用存活复验通过：调用 1 建 `PersistProbe` 图 → 调用 2 读回 `root children=1` →
`session_info` 列出该图 → `list_ui` 列出 → `capture_figure` / `capture_app` 跨调用截图落盘。
两张 PNG 目视审查通过（坐标轴/刻度/中文标题渲染正常）。#23 链路（`evaluate_logged` 落盘 +
`tools.log` 审计流可读）同样通过。

### 代理回归

26 + 17 + 15 = **58/58 全绿**（本轮零代理改动，例行复跑确认）。

### 重启后现役链路复验（客户端重启切换真实验证）

- 7 个服务器实例日志全部 `v0.16.2`，watchdog 套接字落在新 `--log-folder` 目录；
  进程树 node 代理 → 0.16.2 exe → watchdog/启动器 → 引擎，`feature('getpid')` 逐级对上。
- **实测发现：0.16.2 不带 `--matlab-display-mode` 时默认回到 `desktop`**（MATLAB 以 `-desktop`
  拉起，日志配置态 `MATLABDisplayMode:"desktop"`），不再是 0.16.0 的 nodesktop。
  现役链路验证图形跨调用存活：调用 1 建 "RestartCheck" 图 → 下一个调用 `session_info` 即列出，
  无需再显式传 `--matlab-display-mode=desktop`。代价是会话会带起一个 MATLAB 桌面窗口；
  仍要无桌面的旧语义就显式传 `--matlab-display-mode=nodesktop`。

## 官方 issues 全量复测（0.16.2 实测取证）

### 复现/复测到的关键结论

| Issue | 0.16.2 状态 | 本机证据 |
|---|---|---|
| #123 不完整语法卡死会话（open） | **仍未复现**（0.16.0 已修的状态保持） | 缺 `end` 的 for 块 8.1 s 返回"至少缺少一个 END"；后续调用 162 ms 正常（AFTER_WEDGE_999 / RECOVERED_111） |
| #68 dbstop 锁死（open） | **未复现** | 触发错误后 `dbquit` 被调试模式拒绝，但会话仍可用（AFTER_DBSTOP_222），关 dbstop 恢复 |
| #88 启动 flag 被忽略（open） | **未复现** | flag 开启 30 s 零 MATLAB 进程拉起 + 日志配置态 `InitializeMATLABOnStartup:false`（进程级 + 日志级双证据；初测的假阳性来自 WQL LIKE 模糊匹配把辅助进程算进去了） |
| #126 取消→重启杀会话（closed: stale，**非修复**） | **仍存在** | 双模式取证：`mode=new` 与 `mode=auto` 下，服务器被杀后 watchdog 均记录 `Adding process to kill` 并杀死其拉起的 MATLAB；重启后 MARKER_LOST。官方是按 7 天无回复自动关闭的，没有修复 |
| #109 不停服脱钩 MATLAB（closed: stale） | 同 #126 家族，仍不支持 | 优雅关 stdin 与 SIGKILL 两场景：watchdog 均杀 MATLAB（kill 记录 2/4 条），无重附着 |
| #119 长调用 HTTP 500（closed: completed） | 上游以客户端 `timeout` 配置结案 | 本机弃调双场景行为与 0.16.0 一致；"超时后引擎继续占用"的诊断由占用守卫承担（15/15 回归） |
| #124 R2024b telemetry 挂死（closed） | N/A（R2024b 特有）+ 缓解生效 | 本机 R2025a；日志 `Telemetry disabled by configuration`、`DisableTelemetry:true` |
| #125 watchdog .sock 无法访问（closed: dup #37） | 未复现 + 缓解固化 | 自定义 `--log-folder` 下 sock 正常创建；**缓解已写入客户端配置示例**（日志目录移出 AppData，规避 #37/#117/#40 同族问题） |
| #63 让 agent 看到图（open） | **已覆盖** | desktop 模式 13/13，跨调用出图 + 两张截图目检通过 |
| #23 命令历史（open） | **已覆盖** | `tools.log` 审计流水 + `evaluate_logged` 全量日志 |
| #31 MATLAB 启动执行代码 `-r`（open） | 上游 workaround **实测生效** | `startup.m` + `--initial-working-folder`：会话首调用即见 `MARKER=STARTUP_RAN_31`、pwd 正确 |
| #29 把 analyzer 结果带给 agent（open） | **已覆盖** | `check_matlab_code` 返回带 `severity` 的 JSON、`check_code_tree` 全树分级（第 5 轮起用官方 `-severity` 刻度） |
| #22 打开/关闭 MATLAB 桌面（open） | 功能请求（上游 roadmap） | 本层对应能力：`--matlab-display-mode=desktop` |

### 其余 issue 的归档口径（逐条过目，本机不适用）

- **上游已实现/已确认**（closed: completed）：#71（env var 指定 matlab root）、#67（stdio 生命周期即预期）、
  #50（复用桌面指引）、#39/#36（build 工具）、#65/#62/#53/#52/#46/#45 等 0.16.0 前已闭环项。
- **上游 not_planned / stale 关闭**：#74（禁用内置工具）、#90（自定义命令过滤）、#77、#26、#38。
- **环境不适用**（macOS 专属：#98/#93/#92/#95/#94/#66/#89/#42；沙箱/第三方客户端专属：#99/#40/#117/#102/#107/#91/#82/#79/#84/#78/#30/#28/#106/#86/#108/#118/#127；旧版 MATLAB / existing-session 模式专属：#124/#113/#114/#100/#101/#103/#61/#64/#97/#60/#116/#110；安装器/文档：#128/#116/#33/#69/#59/#48/#54/#83/#96；容器/分发：#105/#129）。
- **开放功能请求，扩展层不适用**：#55（编辑器上下文）、#57（busy 状态）、#44（install_matlab）、
  #41（支持包自动安装）、#72（多 MATLAB 选择）。其中 #72 的核心诉求（实例隔离、避免静默换会话）
  由每客户端 `--matlab-session-mode=new` 独立实例满足——本轮全程 5+ 并发 server×MATLAB 实例实测互不串扰。

## 升级操作

1. 备份：`backup/v016/matlab-mcp-server-windows-x64_v0.16.0.exe`
   （SHA-256 `7c70fdc69e7e7d4762732fede64f348b18ecbc89c3de705f9dde89a86d1883ea`，与现役逐字节核对一致）。
   **全部验收通过后按计划删除**（官方 release 随时可取回）。
2. 现役：`matlab-mcp-server-windows-x64.exe` = **0.16.2**
   （SHA-256 `22c1c2bf06629dbff0f0f61c07ee95b3f9a09b622ec798dc97ad3406514b4f0a`）。
   下载经镜像加速（直连 release CDN 被重置），身份以 serverInfo 版本串 + 全套实测双重确认。
3. 命令行参数无需改动：`--matlab-root` / 两个 `--extension-file` / `--disable-telemetry=true` /
   `--initialize-matlab-on-startup=false` 全部兼容（本报告即用同参数实测）。
4. 客户端需**重启一次**让新连接换用 0.16.2（旧进程在旧映像上继续运行不受影响）。
5. （加固，可选但推荐）给服务器加 `--log-folder=<仓库>/extensions/logs/server`：watchdog 套接字随
   日志目录走，移出 AppData 可规避 #37/#125/#117/#40 一族"access denied for socket file"报障；
   `logs/` 已在 `.gitignore` 内，不会污染仓库。
6. `MC_WEDGE_AFTER_MS` 语义不变：客户端 120 s 超时维持 110 s 阈值。
