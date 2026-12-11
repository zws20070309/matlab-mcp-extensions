# 官方 0.17.0 升级验收报告

- 升级日期：2026-12-11
- 官方基线：`matlab-mcp-server` **v0.17.0**（2026-12-10 发布）
- Windows 二进制：`matlab-mcp-server-windows-x64.exe`
- SHA-256：`127f40b9d1600c50b001f8b591e677d51c0f757d33deecdf1f5c6552ae5cfbb4`
- 上一基线：v0.16.2（SHA-256 `22c1c2bf…f4f0a`，备份在验收通过后已删除）

## 1. 官方 0.17.0 改了什么

发布说明只有两条：新增对 forthcoming features 的支持；修复连接 MATLAB 时会话 ID 的读取。
实际提交（v0.16.2…v0.17.0，8 个）范围大得多：

| 提交 | 内容 |
|---|---|
| `e50958db` | 沙箱工作流：attach 模式的多会话管理与会话更新机制 |
| `5fafed9d` | MATLAB proxy 的请求/响应传输支持 |
| `5fa5da6d` | 路径校验整体下移到 MATLAB 侧 |
| `651b2465` | 从 `getClientId` 读取 `matlab.session.id` |
| `672b1eac` | 连接时把 `evalMCP` 等助手装入 MATLAB userpath，并自动清理（`attach_lifetime.m`） |
| `fd56f9ae` / `0ecb0da6` / `2332b64f` | 构建脚本、Linux DISPLAY 文档、本地化 |

工具定义未动：`tools/list` 与 0.16.2 **逐字节 0/37 差异**（37 个工具的名称、描述、
inputSchema、required 全部一致）。风险集中在行为侧。

## 2. 升级操作

1. 备份 0.16.2 exe 到 `backup/v0162/`，校验 SHA-256 与原文件一致。
2. 从官方 release 下载 0.17.0（GitHub 直连被网络阻断，经镜像下载，大小 20,062,048 B，
   SHA-256 与官方 digest 一致）。
3. 先以 `backup/v0170/…exe` 作为测试目标跑完全部验收；验收通过后再切换。
4. 切换：先把仓库根的 0.16.2 改名为 `.0162`（Windows 允许重命名正在运行的 exe），
   把 0.17.0 复制到仓库根，确认 `--version` 与 SHA-256，再删除 `.0162` 与 `backup/v0162/`。
   正在运行的 MCP 服务器仍映射旧映像，重启后生效。
5. `~/.zcode/cli/config.json` 的 exe 路径不变（仍指向仓库根），参数不变
   （`--log-folder`、两个 `--extension-file`、`MC_WEDGE_AFTER_MS=110`）。

## 3. 37 工具验收

### 3.1 主电池（74 用例，nodesktop，直连与经代理各一轮）

工具覆盖：5 个内置 + 32 个扩展全部命中，含每个工具的正常路径与至少一条错误/边界路径。

| 类别 | 结果 |
|---|---|
| 内置 5 | `detect` 返回 110 个产品与 R2025a；`evaluate` sum=136、中文保真、`error` 返回 isError；脚本带 workspace 参数 a=7 得 49；参数化测试 2×2=4；`check_matlab_code` error/warning severity 正确 |
| 路径校验（0.17 新行为） | 相对路径 → `not a valid absolute path on the MATLAB host (Windows)`；缺文件 → `resource not found`；错扩展名 → `file must be a MATLAB file (.m, .p)` |
| 异步 9 | `eval_async` code/codeFile 均入队；`evaluate_logged` 单行与 codeFile；`submit_job` 成功与坏 JSON 提交期拒绝；`submit_sweep` 3 槽/空槽/`'[]'` 三种对账；4 个 notFound 负路径 |
| 文件/变量 2 | `file_op` 14 动作全过：写/追加/startLine 读/哈希/SHA-256 与内容一致/列表/尾部/存在/属性/建目录/复制/JSON 校验（好/坏带行列）/查找（递归默认与 `recursive:false`）/定点替换（成功与计数不符拒绝）/删除 dry-run；`get_variable` summary/json/int64>2^53 精确/复数 real+imag |
| 图形会话 5 | nodesktop 下三个图工具给出 `noFiguresNodesktop` 补救路径；`session_reset` dry-run 正确 |
| 质量测试 9 | `env_report` 110 产品；`resolve_capability` 按函数名；`code_refresh`；`check_code_tree` error=1；`run_tests` 2/2；`suite_run` CERTIFIED（4 文件 5 用例、树指纹一致）；`suite_status`；`steps_run` 2 步；`longrun_preflight` GO |
| Simulink/GPU 7 | `sl_build` 三块模型；`sl_sim` max=2·sin(1)≈1.68294；`sl_compare` shift+0；`gpu_probe` 报告设备不可达（RTX 5060 需 forward compatibility）；`gpu_mc` 真机 GPU mean=0.32397（1000 样本，1.0σ）；`enable_checkpoint` 夹到 10s 并落盘；`restore_checkpoint` 恢复 7 变量、历史 20 份 |

结果：59 条正常路径全部通过；15 条为**预期错误路径**（坏 JSON、notFound、相对路径、
缺文件、错扩展名、计数不符、nodesktop 无图），全部返回预期文案。经代理复跑同样一致。
`suite_run` 在代理轮首次因测试遗留的 10 个 MATLAB 触发 `hostGate`（内存 1342 MB）拒绝启动，
清理后单独复跑 `suite_run`/`suite_status` 通过——这是工具的保护逻辑，不是回归。

### 3.2 异步全生命周期（直连 19/19，经代理 19/19）

- `submit_job` sq_fn(5) → finished，`done.json` status=finished、outSummary sum=25
- 慢作业（pause 30s）运行中 `cancel_job` → cancelled
- `submit_sweep` `[[1],[2],[3]]` → 3 个 finished，输出 1/4/9
- 慢扫描运行中 `cancel_sweep` → cancelled
- `eval_async` codeFile（2000 行输出）→ finished，run.log 含 HEAD 与 TAIL `sum=2001000`

### 3.3 图形桌面试跑（desktop，10/10，经代理）

建图（plot 1:10 + 中文标题）→ `session_info` open figures:1 → `list_ui` 7 objects →
`capture_figure` 落 PNG → 建 uifigure（中文标签）→ `list_ui` 2 components →
`capture_app` 落 PNG → 跨调用 `findall` 仍见 2 个图 → `session_reset` dry-run 不动图。
两张 PNG 逐项目检：坐标轴/标题/中文标签/曲线数据均正确。

## 4. #130：多服务器并发 evaluate 串话（0.17.0 仍存在，本仓库已修复）

### 4.1 复现

4 个 `--matlab-session-mode=new --matlab-display-mode=nodesktop` 服务器，各自启动独立
MATLAB；同时发 `evaluate_matlab_code`，每个调用打印自己的 tag 与 `feature('getpid')`。

结果（3 轮 × 4 调用 = 12 次）：

```
R1: S1 got S2_R1, S2 OK, S3 got S2_R1, S4 got S2_R1
R2: S1 got S2_R2, S2 OK, S3 got S2_R2, S4 got S2_R2
R3: S1 got S2_R3, S2 OK, S3 got S2_R3, S4 got S2_R3
9/12 crossed
```

每个应答的 pid 都是该服务器自己的 MATLAB，但执行的是别的服务器发来的代码。串行发也串；
共享与独立 `--log-folder` 均可复现。

### 4.2 根因

官方 `+matlab_mcp/mcpEval.m`：

```matlab
fileToShowErrors = 'matlab_mcp_server';
request = struct('requestId', 'matlab_mcp_server', ...
                 'editorId',  'matlab_mcp_server', ...);
```

多个 MATLAB 进程共用同一个 Live Editor 文档键，后写者覆盖先写者。官方 issue #130 给出
的临时修复就是把这 3 处改成进程唯一。0.17.0 的 release 未包含该修复。

### 4.3 本仓库修复（代理层，不改 exe）

`mcp-schema-fix-proxy.mjs` 新增“跨进程 mcpEval 隔离”：

1. 服务器把 `mcpEval.m` 复制到 `--log-folder/matlab-session-*/+matlab_mcp/`；代理 200ms
   watch 该目录。会话目录比 MATLAB 就绪早数秒落盘，因此在 greeting 调用 `EvalWithCapture`
   加载该函数之前就能完成改写。
2. 把 3 处固定键替换为**按文件路径派生**的唯一 ID（FNV-1a）。按文件而不是按代理派生：
   多个代理会补同一个共享 log 目录，按代理派生会让兄弟会话拿到同一个 ID（实测共享目录
   仍串话、R2 也不恢复，就是这一步踩出来的）。
3. 临时文件 + rename 原子替换。直接写会让并发读者读到半截文件，实测出现过
   `局部函数不能与脚本同名` 的坏副本。
4. 为什么不是“先调 `detect_matlab_toolboxes` 把 MATLAB 叫起来再改”：greeting 在
   nodesktop 下走 `EvalWithCapture`，MATLAB 一启动就加载了 mcpEval；实测在 detect 之后
   给文件加打印标记，后续 evaluate 不含标记，证明函数已缓存，改文件晚了。

### 4.4 修复后复测

- 4 服务器独立 log 目录：8/8 调用携带自己的 tag，0 串话
- 4 服务器共享同一 log 目录：8/8，0 串话（重复多轮均通过）
- 代理四套回归：26 + 17 + 15 + 8 = **66/66**
- 74 用例电池经代理复跑、异步 19/19 经代理复跑均通过

开关：`MC_EVAL_ISOLATION=0` 关闭；没有 `--log-folder` 时无法定位副本，代理写一行诊断并跳过。
补丁只作用于本次会话的副本（服务器每次启动重新生成），exe 与官方源码均未改动。

## 5. 官方 issue 复测

| issue | 状态 | 本次实测 |
|---|---|---|
| #130 并发串话 | **open；本仓库已用代理修复** | 0.17.0 仍 9/12 串话；隔离后 0/8，见上 |
| #123 缺 `end` 卡会话 | **已改善（随 display mode 分化）** | `nodesktop`：直接报 `至少缺少一个 END`（约 11–18s），会话继续可用；随后裸 `end` 报 `非法使用保留关键字`，直接发新代码即可。`desktop`（默认）：仍是空返回 + continuation，补发裸 `end` 执行缓冲块并恢复；两种模式都不再需要特殊恢复流程 |
| #132 existing attach 静默失败 | **按官方步骤验证通过** | R2025a：工具箱加入路径 + `shareMATLABSession()` + MATLAB 空闲 → `existing`/`auto` 均 attach 成功并执行代码。旧 `sessionDetails.json` 指向已删除证书、或工具箱未注册（`installedToolboxes`=0、`shareMATLABSession` 不在路径）是复现条件；服务器 debug 日志会显示会话目录权限检查失败。attach 后关闭服务器，共享 MATLAB 存活 |
| #126 watchdog 杀 MATLAB | 已知行为，未变 | `new` 模式关闭服务器仍结束它启动的 MATLAB；占用守卫继续作为对策。`auto` attach 到共享会话时不误杀 |
| #133 watchdog socket 拒绝访问 | duplicate（#37/#125/#117 族） | 本机默认临时目录启动正常；`--log-folder` 指向仓库内目录的缓解继续有效 |
| #129 / #105 / #99 | enhancement / 环境特定 | 与本扩展层无关，未改 |

## 6. 行为变化与适配结论

- 接口零破坏，扩展层无需改 `.m` 或注册表。
- 路径校验下移到 MATLAB：错误文案更明确，扩展层的路径处理不受影响。
- `existing` 模式参数互斥更严格：`matlab-root`、`initial-working-folder`、
  `matlab-display-mode` 均不可与 `existing` 同时出现；且仍是一次报一个。
- 0.17.0 默认 display mode 仍是 `desktop`（图形跨调用开箱可用）。
- `auto` 模式可 attach 到共享会话；关闭服务器后共享 MATLAB 存活（`attach_lifetime`）。
- 缺 `end` 的行为随 display mode 分化：`nodesktop` 明确报错且会话可用；`desktop`（默认）仍是
  空返回 + continuation（补发 `end` 执行缓冲块）。README 已按两种模式同步。

## 7. 证据与产物

- 测试工作区：`D:\Desktop\临时\matlab-fulltest-0170\`
  - `cases_0170_full.json` / `results/res_full_v0170.json`（直连）
  - `results/res_full_v0170_proxy2.json`（经代理）
  - `results/async_proxy.log`、`results/crosstalk_*.log`、`results/attach2_*.log`
  - `shots/u0170_fig1.png`、`shots/u0170_app1.png`
- 代理回归：`proxy.test.mjs` / `proxy-backpressure.test.mjs` /
  `proxy-wedgeguard.test.mjs` / `proxy-eval-isolation.test.mjs`
- 本机链路：`extensions/logs/server/` 下服务器日志为 v0.17.0，`--log-folder` 套接字正常。

## 8. 重启后现役链路复验（2026-12-11 20:31 起）

生产配置（`config.json`：代理 + 仓库根 0.17.0 + `--log-folder` + 两个注册表）重启后实测：

- 新起的服务器进程启动时间 20:31:57–20:32:00，`server-*.log` 均记录
  `github.com/matlab/matlab-mcp-server v0.17.0`。
- 真实 MCP 调用通过：`evaluate_matlab_code` 返回 `U0170_LIVE=170 pid=4580`；
  `get_variable` 对 `magic(3)` 返回 min=1 / max=9 / mean=5；
  `detect_matlab_toolboxes` 返回 110 个产品与 R2025a。
- #130 隔离在现役会话生效：`matlab-session-739805698-3104252383/+matlab_mcp/mcpEval.m`
  已带唯一键 `matlab_mcp_server_mcpfix_38024_mxiytvsi_11cmz3q`，代理日志在
  12:33:08Z 记录 `ISOLATION patched`；同目录其他会话的键互不相同。
- 说明：升级前启动的另一个客户端进程仍映射旧映像，需该客户端自行重启后才会切到
  0.17.0；本仓库与 ZCode 链路已完整运行在 0.17.0。
