# 变更记录

本仓库是对官方 `matlab-mcp-server` 的扩展层，按日期记录"实测发现 → 修复 → 回归"。
每条都能在 `extensions/docs/` 或代理回归测试里找到对应证据。

条目与官方 exe 版本解耦，官方基线见各条目标题。

---

## 2026-12-11（下）— 37 工具独立实测的 5 项修复（官方基线 v0.17.0）

对同日完成的 37 工具独立实测逐条复核并真实链路复测，发现的 5 项问题全部修复：

| 级别 | 缺陷 | 修法 / 证据 |
|---|---|---|
| P1 | `file_op` 的 `tail`/`read` 尾行差一：文件以换行结尾时（日志常态），`maxLines=N` 只返回 N-1 行真实内容（4 行文件 tail 2 → 只回 line4） | 行操作前只剥掉一个行终止符（LF/CRLF，真实空尾行仍保留）；无 `pattern`/`maxLines` 的原始 read 不剥，保持字节不变。复测：tail 2 → line3/line4、tail 4 → 全部 4 行、无尾换行文件不变、`a\nb\n\n` 的 tail 1 仍返回空行、raw read 保留尾换行 |
| P2 | `file_op` 的 `hash` 目录模式忽略 `recursive:false`；同时缺省值必须保持历史全递归 | `rec` 缺省 true（缺键不能悄悄变成仅顶层）；目录 `false` 走 `mcp_walk(...,1)`；单文件仍输出原单行格式。复测：目录缺省 2 文件、false 1 文件（仅 top.txt）、true 2 文件 |
| P2 | `restore_checkpoint` 的可用快照清单 `stamp` 全是 `12` | R2025a `regexp(...,'once')` 返回的是匹配起始下标；改用 `'match','once'` 并抽成 `stamp_from_name`。复测：清单显示 `20261211_212510` 等真实戳 |
| P2 | 定时器运行中「清空→立即 restore」会装载空快照，仅回 `restored 0 variable(s)`，无提示 | 恢复 0 变量时输出 WARNING，并扫描历史给出最新**非空**快照的 index/stamp/时间/变量数，提示先停表或按戳恢复。复测：`restored 0` + `Newest non-empty snapshot: index=-2 stamp=20261211_214441 (1 variable(s))`；按 -2/戳恢复 1 变量且无警告 |
| P2 | 文档把 0.17.0 缺 `end` 的语义写成“一律立即报错”，实际随 display mode 分化 | README 双语、CHANGELOG、升级报告、SCHEMA-FIX-README 均按 `nodesktop`（立即报 `至少缺少一个 END`，裸 `end` 非法）与 `desktop`（默认，空返回 + continuation，补 `end` 执行缓冲块）分别写明 |

### 回归

- `check_code_tree` 全树 60 个 `.m`：**error=0**
- 74 用例主力电池：74/74 符合预期（59 正常 + 15 条预期错误路径）；其中 `suite_run` 因现役 MATLAB 占用触发 `hostGate`，改在现役会话复跑 `u0170e` → **CERTIFIED**（4 文件 5 用例、树指纹一致）
- 定向复测 15 + 7 + 4 + 2 例：尾行三态、CRLF/空文件/真实空尾行、hash 三态、stamp 清单、空快照警告、按 -2/戳恢复正常路径全过
- 说明：实测会话里 `nodesktop:new-code` 报「字符向量未正常终止」是其测试用例 JSON 把 `\n` 写成真实换行导致的夹具错误，非产品缺陷；同一会话随后的 alive 用例正常

---

## 2026-12-11（上）— 官方 0.17.0 升级验收与 #130 跨进程串话修复（官方基线 v0.17.0）

官方 0.17.0（2026-12-10 发布）改动集中在会话管理与沙箱工作流：8 个提交覆盖
attach 多会话管理、MATLAB proxy 传输、路径校验下移到 MATLAB、会话 ID 读取、
userpath 助手安装/清理；发布说明另称修复了连接 MATLAB 时的会话 ID 读取。
`tools/list` 与 0.16.2 **逐字节 0/37 差异**，风险全在行为侧。

### 实测结论（全部真实链路）

- **接口**：37 工具（5 内置 + 32 扩展）名称/schema/描述 0 差异
- **74 用例主力电池**（nodesktop，含负路径）：59 通过 + 15 条预期错误路径全部按预期
  报错；直连与经代理各跑一轮。数值锚点：`magic(4)` sum=136、参数化测试 2×2=4、
  扫描平方 1/4/9、`sl_sim` max=2sin(1)≈1.68294、`gpu_mc` mean≈0.324（1000 样本，
  1.0σ 内）、int64>2^53 精确十进制、checkpoint 恢复 7 变量
- **异步作业/扫描全生命周期**：直连 19/19、经代理 19/19（提交→finished→done.json
  sum=25；运行中 cancel_job 落 cancelled；扫描 1/4/9 对账；cancel_sweep 落 cancelled；
  eval_async codeFile 落盘 sum=2001000）
- **代理四套件** 26+17+15+8 = **66/66**；`--probe`（完整生产参数）37 工具、修补 1 处、
  幂等、exit 0
- **0.17.0 默认 display mode 仍是 `desktop`**；attach 模式验证通过且关闭服务器后
  共享 MATLAB 存活（#109 行为改善）

### 发现与处理

| 级别 | 发现 | 处理 |
|---|---|---|
| P0 | **官方 #130 仍在**：4 个 `--matlab-session-mode=new` 服务器同时 evaluate，12 次调用 **9 次串话**——每个应答 pid 是自己的 MATLAB，执行的却是别的服务器发来的代码。根因：上游 `mcpEval.m` 把 `requestId`/`editorId`/`fullFilePath` 固定为 `'matlab_mcp_server'`，多进程共用同一 Live Editor 文档键，后写者覆盖先写者 | 代理新增**会话副本隔离**：200ms watch `--log-folder` 下的 `matlab-session-*/+matlab_mcp/mcpEval.m`，在 greeting 加载前把 3 处固定键改成**按文件派生**的唯一 ID（FNV-1a，多个代理补同一共享目录也不会撞 ID）；原子替换避免读到半截文件。复测：每服务器独立 log 目录 8/8、共享 log 目录 8/8，0 串话 |
| P1 | 0.16.2 上「缺 `end` 代码块空返回并进入 continuation」的 #123 行为在 0.17.0 随 display mode 分化：`nodesktop` 直接报 `至少缺少一个 END`（会话可用，裸 `end` 报非法关键字）；`desktop`（默认）仍是空返回 + continuation，补发 `end` 执行缓冲块 | 无需仓库侧补丁；README「实测语义」按两种模式分别写明 |
| P1 | `--matlab-session-mode=existing` 在参数校验上更严格：`matlab-root` 与 `existing` 不兼容（此前已知 `initial-working-folder`/`matlab-display-mode` 也不兼容），且是逐个报 | 升级报告记录；attach 操作步骤按官方要求：先 `shareMATLABSession()`，服务器参数不带这三项 |
| P2 | 路径校验下移到 MATLAB 后，`run_matlab_file`/`check_matlab_code` 的错误前缀变为 `path validation failed:`，相对路径、缺文件、错扩展名各有明确文案 | 行为更好，无需适配；验收用例逐条核对 |

### #132 / #126 / #133 复测

- **#132 attach 静默失败**：按官方文档在 R2025a 上验证通过——把工具箱加入路径后
  在**空闲** MATLAB 里执行 `shareMATLABSession()`，`sessionDetails.json` 写入当前
  connector 证书，服务器 `existing`/`auto` 均能 attach 并执行代码；关闭服务器后共享
  MATLAB 存活（新 `attach_lifetime` 机制）。原 issue 的失败可归因于：会话文件指向已
  不存在的证书（旧文件）、或工具箱未注册（`installedToolboxes` 为 0，`shareMATLABSession`
  不在路径上）。排查路径已写入报告
- **#126 watchdog**：`new` 模式下关闭服务器仍会结束它启动的 MATLAB（release 说明未提
  此行为变化）；占用守卫继续作为对策。`auto` 模式 attach 到共享会话时不再误杀
- **#133 watchdog socket 拒绝访问**：本机默认临时目录启动正常；与 #37/#125/#117 同族，
  `--log-folder` 指向仓库内目录的缓解继续有效

---

## 2026-11-28（下）— 全量实测后的独立复核收尾（官方基线 v0.16.2）

对同日完成的 37 工具全量实测及其 8 处修复做逐行独立复核：重读全部修复 diff、grep 复核键位表
与实现的一致性、同链路重放关键用例。8 处修复本身全部成立；复核抓出 **4 处遗漏**，全部
修复并同链路复测（改动仅 `file_op.m` / `mcp_sweep_core.m` / `submit_sweep.m`）：

| 级别 | 遗漏 | 修法 |
|---|---|---|
| P2 | `file_op` 新引入的按动作键位表中 **hash 漏列 `recursive`**（实现实际在读）——对目录 `hash` 传 `recursive` 这个合法键会被发"键未被使用"的假警告 | 键位表补上 |
| P2 | 键位表给 **find 列了 `recursive` 但实现从未读取**——正是键位校验要消灭的"键被静默忽略"类，白名单反而把它合法化了 | 实现 `recursive`（默认 true 保持历史全递归；false = 仅 target 顶层，`mcp_walk(...,1)`）；默认值显式处理而不用 `truthyget`（其对缺键返回 false，会悄悄把历史默认改成仅顶层） |
| P2 | **sweep 单槽 `'[]'` 未被守卫**：`mcp_split_json('[]')` 与 `''` 都坍缩成一个隐式 `'{}'` 槽 → 照旧提交 1 个 no-op 作业——空槽假 finished 的单槽形态 | core 对整包 `'[]'` 直接路由进 EMPTY_SLOT 守卫（planned=1 skipped=1 submitted=0，VERDICT 如实报未入队） |
| P2 | `submit_sweep` 包装层 **planned 记账与清单矛盾**：打印用 `numel(parts)`，`''` 载荷时 parts 为空但确实提交 1 个作业 → 打出 planned=0 submitted=1（清单 count=1）；`'[]'` 归一化后同样不等 | planned 统一用归一化后的 n（`''`=1、`'[]'=1`、多槽=槽数） |

### 复测证据（真实链路）

- `find` 缺省（不带 recursive）= 2 文件 2 命中（递归保持）；`recursive:false` = 仅顶层 1 文件
- `hash` 目录 + `recursive:true` → 不再有假警告，2 文件全哈希
- `submit_sweep('[]')` → planned=1 submitted=0 skipped=1 EMPTY_SLOT；`submit_sweep('')` →
  planned=1 submitted=1 → finished（夹具按 `out=f(params)` 契约修正后 sum=7）
- 多槽守卫回归：`[[1],[],[3]]` → planned=3 submitted=2 skipped=1 不变
- `submit_sweep` lint 零发现；functions/ 60 个 `.m` error=0；代理三套件 26+17+15=58/58；
  `--probe`（完整生产参数）37 工具/修补 1 处/幂等/exit 0

## 2026-11-28（中）— 37 工具全量暴力测试（官方基线 v0.16.2）

37 个工具在新工作区（fixtures 独立夹具仓 r7repo + 专用 sq_fn/slow_fn 等）逐个打到细节与边界，
全部走真实 MCP 链路，数值说话。

### 37 工具结果（37/37 功能 PASS，附数值证据）

- 内置 5：`magic(4)` min=1/max=16/mean=8.5、中文保真、`error('boom 中文')` isError；
  参数化测试 2×2=4 TestResults 全过；check_matlab_code line/column/severity 齐全；
  版本行 25.1.0.2943329。缺 `end` 代码块=空返回+`end` 可恢复不卡会话（官方命令窗口
  continuation 行为，文档已载明恢复法，记 P2-0 已知边界）
- 异步 9：三必填 schema（漏 codeFile=InputValidationError）、作业 sum=500500/prod=1024、
  `running→cancelled`（UserCancellation）、扫描 1/4/9 对账、list_jobs 四态交叉一致、
  evaluate_logged 56845B 落盘 sum=2001000 对账
- 文件变量 2：file_op 14 动作全过（SHA-256 与 hashlib 逐字节一致、startLine=2 行首无吞行、
  超界报真实 2002 行、sub 计数不符拒绝+留 .bak、json 定位"第3行第17列"）；
  get_variable int64>2^53 输出精确字符串 9007199254740993、复数拆 real/imag、
  混合表按列、datetime 诚实 unsupported
- 图形会话 5：跨调用 open figures:1、list_ui 31 objects、双截图目检（sin 曲线 +
  uifigure 中文标签）、session_reset dry-run→yes→figures 关 vars 留
- 质量测试 9：run_tests 诚实报 1/2 与 NOT A PASS；check_code_tree severity 刻度正确
  （broken=error）；suite_run 两本账 4/4+5/5、NOT_CERTIFIED、续跑 CERTIFIED+MULTI_TREE
  诚实标注；steps_run 5 步链+sub 拒绝；进程计数与 pwsh `Name='MATLAB.exe'` 精确一致
  （LIKE=10 是代理 exe+helper 污染，陷阱实锤）；resolve_capability 按函数名契约
  parpool=AVAILABLE/lhsdesign=MISSING+许可覆盖提示
- Simulink+GPU 7：三块模型、max=1.68294=2sin(1)、sl_compare 逐点 5.1e-15<1e-12
  GATES 3/3、gpu_probe 5e7 样本对解析值 33.8667（1.57σ）加速 8.96x、
  gpu_mc mean=0.3331019957≈1/3 且 `{"n":1000}`→N=1000 别名生效、
  checkpoint "10"过/"abc"=badPeriod、restore 19/19 逐变量对账

### 本轮实测发现并修复（6 文件 8 处，全部最小复现→修复→同链路复测→58/58 回归）

- **P1-1** `mcp_sweep_core.m`：显式多槽参数数组里的空槽 `[]` 被静默顶替成 `{}`
  入队成 no-op 作业且计入 finished（实测 `[[1],[],[3]]` → 中槽 size=[0 0]、finished=3）。
  修复：多槽时空槽/`[]` 槽拒绝并入 skipped（EMPTY_SLOT），planned=3 submitted=2 skipped=1
  如实记账，manifest 标 "(empty slot) not-submitted"
- **P2-1** `mcp_submit_job_core.m`：坏 paramsJson（`{invalid`）提交时不校验，占队 ~21s 后
  才在 runner 侧死于 MATLAB:json:ExpectedNameOrEnd。修复：提交时 jsondecode 试解析快速
  失败（`[submit_job:badParamsJson]`），'' 语义不变
- **P2-2** `file_op.m`：read 的 startLine=1 落进 tail 分支（`elseif sl > 1`），显式
  startLine=1+maxLines 拿到的是**末尾** N 行；且 line_offset 从未处理 wantLine=1
  （`seen==0` 永不命中）。修复：startLine 给定即正向读 + line_offset 对 wantLine≤1
  返回 0；startLine=1 现返回前 N 行（"kept the first 4 line(s) from startLine"）
- **P2-3** `file_op.m`：opts 键跨动作误用静默忽略（list 传 find 才认的 `glob` =
  无过滤全量返回）。修复：新增按动作键位校验 `mcp_fileop_warn_unused_keys`，
  误用键打 WARNING 点名
- **P2-4** `file_op.m` find 报错文案 "opts.pattern (regex)" 与实现矛盾（pattern 还需
  `opts.regex=true`），文案如实更正
- **P2-5** `get_variable.m`：datetime/duration/categorical/string/cell 的 summary 只有
  class+size（json 侧 unsupported note 却指引用 summary）。修复：summary 补有界值预览
- **P2-6** `session_reset.m`：what 里未知 scope token（gpu/nonsense_scope）静默忽略，
  调用方可能误以为已重置。修复：WARNING 点名 + 列出合法值
- **P2-7** `longrun_preflight.m`：testsDir 相对路径按会话 CWD 解析（suite_run 按
  repoRoot），CWD≠repoRoot 时假 NO-GO "0 test files"。修复：统一走
  `mcp_repo_path(repo, ...)`；相对 "tests" 复测 4 files GO

（另录 2 条不改码的实测澄清：evaluate_logged 的 code 参数按文档须单行/@@NL@@/codeFile，
多行直发会在引擎侧拼坏 end 配对——按文档走 codeFile 即可；resolve_capability 契约是
函数/特性名而非产品名，产品名直接 which 不到会误报 MISSING，aliasMap 覆盖 25 个常用函数。）

### 收官回归

- 代理三套件 **26+17+15 = 58/58**；`--probe`（完整生产参数）37 工具/修补 1 处/幂等/exit 0
- `check_code_tree` 全树 79 files（functions/ 60 个仓库 `.m`）**error=0**
- 测试工作区与全部夹具：`D:\Desktop\临时\matlab-fulltest-r7\`（fixtures/results/shots）

---

## 2026-11-28（上）— 官方 0.16.2 升级验收（官方基线 v0.16.2）

**纯验收：扩展层零代码改动。** 官方 0.16.1/0.16.2 只升依赖修 CVE（源码级取证：5 个提交全在
go.mod/Makefile/本地化文档/系统测试），本轮全部工作是实测确认"好的没有变坏"。

### 实测结论（全部真实链路）

- `tools/list` 与修复后 0.16.0 **逐字节 0/37 差异**；代理 `--probe` 37 工具、修补 1 处、幂等
- 35 用例主力电池：32 过 + 3 预期错误路径，**与 0.16.0 逐项对齐，0 回归**
  （`enable_checkpoint` 两用例从旧基线的失败转为通过 = 早前修复生效的确认，两版本输出逐字一致）
- 补充 12/12：`submit_job` 结果=9、扫描平方 1/4/9、运行中 `cancel_job`/`cancel_sweep` 落
  `cancelled`、`gpu_mc` 真机 GPU（RTX 5060）mean=0.333102≈1/3
- desktop 模式 13/13：图形跨调用存活、双截图目检通过
- 代理三套件 58/58；`check_code_tree` 全树 60 个 `.m` 维持 0 error
- 重启切换实测：现役链路 7 实例日志全 `v0.16.2`、`--log-folder` 套接字生效；
  **0.16.2 默认 display mode 回到 `desktop`**（图形跨调用开箱可用，与 0.16.0 的 nodesktop 不同）

### issues 全量复测（详见验收报告）

- 仍在且无官方修复的：**#126 watchdog 杀会话**（7 天无回复被自动关闭，双模式取证仍在）→ 占用守卫
  对策继续有效；#109 同族。**#37 族套接字报障** → 缓解固化进配置示例（`--log-folder` 移出 AppData）
- 未复现保持：#123（已修状态保持）、#68、#88（进程+日志双证据）、#124、#125
- 上游 workaround 实测生效：#31（`startup.m` + `--initial-working-folder`）
- 本仓库已覆盖保持：#63（agent 看图）、#23（命令历史）、#29（analyzer 结果可达 agent）

---

## 2026-11-05 — 全工具真实链路实测（官方基线 v0.16.0）

37 个工具（5 内置 + 32 扩展）在真实 MCP 客户端链路上逐一调用，含数值核对与方法级验证。

### 修复

| 级别 | 缺陷 | 修法 |
|---|---|---|
| P1 | `check_code_tree` 按消息关键词猜严重级别，缺 `end` 的**真 error 被算成 warning**，整树输出 `VERDICT: no errors` | 改用 `checkcode(f,'-severity')`（实测刻度 0=info / 1=warning / 3=error）；无该选项的版本降级为关键词分级并打印 `NOTE` |
| P1 | `get_variable` 的 `json` 模式遇混合类型表/时间表直接失败（`table2array` 拒绝 double + cell） | 逐列序列化，每列按自身类型选 JSON 形式；复数分支额外要求 `isnumeric`（`isreal` 对 cell 返回 true） |
| P1 | `gpu_mc` 的 schema 写 `n`、代码只读 `totalN`，`{"n":1000}` 按默认 1e7 跑且无提示 | `n` 作为 `totalN` 别名在填默认值前生效；schema 描述同步 |
| P2 | `file_op` 的 `startLine` 文档里有、代码里没有，传了静默返回文件尾部 | 实现（行首定位 / 窗口保留前 N 行 / 超界报真实行数）；顺带修掉 0-based 偏移差一与行首被吞两个自查 bug |
| P2 | `steps_run` 传 `logDir:""` 触发 `mkdir` 告警且本次日志不落盘 | 空串视为"用默认目录" |

### 回归

- 代理三套件 26 + 17 + 15 = **58/58**
- `--probe` 真实 exe：37 工具、修补 1 处、幂等、exit 0
- 扩展层 60 个 `.m` 全树 lint：**0 error**

---

## 2026-11-04 — 升级官方 0.16.0（官方基线 v0.16.0）

`tools/list` 定义与 0.15.0 **逐字节一致**（27 项白名单比对 0 差异），风险全在行为侧。

### 修复

| 级别 | 缺陷 | 修法 |
|---|---|---|
| P1 | `enable_checkpoint.periodSeconds` 声明为 `number`，而客户端一律发字符串；0.16.0 严格校验 ⇒ **开/改/关三个动作全部被拒**（4 ms 内失败） | schema 改 `string`（与其余 32 工具一致），函数内 `mcp_num` 解析；非法值不再静默回退 60 s，改报 `enable_checkpoint:badPeriod` |
| P2 | 0.16.0 默认 `nodesktop`，图形不跨调用存活，三个图工具只报 `noFigures` 掩盖真实原因 | 新增 `mcp_no_figures_error.m`：按 `usejava('desktop')` 区分三种情形，给出两条具体补救路径 |

### 上游 issue 实测

#123 已修 · #68 未复现 · #88 已修 · #126 仍存在（官方 watchdog 行为，代理延迟退出经 A/B 对照证明无效，已回滚）
· #63 / #23 本仓库已覆盖。详见 [UPGRADE-0.16.0-REPORT.md](UPGRADE-0.16.0-REPORT.md)。

---

## 2026-11-03 — 队列阻塞根因与占用守卫（官方基线 v0.15.0）

### 根因（实测证据链）

客户端对每次工具调用超时约 60 s。一次 >60 s 的前台调用（高 DPI `exportgraphics`）被客户端
超时抛弃后，**MATLAB 引擎继续执行它**；引擎串行，其后所有调用——包括"提交即返回"的
`eval_async`——排队到 60 s 后同样超时。表现为"MCP 完全无响应"，实测持续约 12 分钟。

### 修复

代理层新增**引擎占用守卫**：

- **秒回诊断**：上一调用在途超过 `MC_WEDGE_AFTER_MS`（越过客户端超时点）时，新调用不再转发
  （转发也必超时），立即返回带占用时长、CPU 探测命令（涨=在干活、平=已僵死）、恢复路径的结果
- **慢调用台账** `extensions/logs/proxy_calls.log`：`CALL` / `SLOW` / `REFUSED` 三类记录
- **僵尸清理**：超过 `MC_WEDGE_STALE_MS`（默认 30 分钟）无应答的条目自动清除
- **开关**：`MC_WEDGE_GUARD=0` 整体关闭，恢复零解析透传

### 回归

守卫 15/15（含真代理进程 × 假慢服务器集成）；旧套件 26/26 + 17/17 零破坏。

### 反证

"代理延迟退出以保住 MATLAB 会话"（对应上游 #126）经 A/B 对照**证伪**：延迟退出让
MATLAB 存活时间更短（+9 s vs +21 s），因为关闭 stdin 加速了服务器收尾，watchdog 更早触发。
该改动已回滚。

---

## 2026-10-28 — 扩展层缺陷集中修复（官方基线 v0.15.0）

8 类缺陷，全部先复现再修：

- 扫描任务空槽导致崩溃（`submit_sweep` 参数数组含空项）
- `run_tests` 在"扫到 0 个用例"时仍报绿
- 目录树哈希用自造 FNV 冒充 SHA（MATLAB 整数运算**饱和**而非回绕，哈希失去意义）
- `sl_sim` 的 StopTime 覆盖失效
- `.bak` 文件被当作模型/函数加载
- `cancel_sweep` / `list_jobs` 在混合状态下误报
- `session_reset` 的作用域与文档不符
- `steps_run` 的 `sub` 步骤在计数不符时未拒绝

## 2026-09-19 ～ 2026-10-12 — 基础层与许可收敛（官方基线 v0.14.0）

- 32 个扩展工具 + 2 个注册表 + 共享 helper 成型
- `mcp_hash_file`：int8 → Java byte[] 封送会把 0x80+ 字节损坏为 0x7F（改用 Java 原生 SHA-256）
- `get_variable`：整数精度丢失（int64 > 2^53 经 double 往返失真）、复数变量令整个 json 模式崩溃
- `env_report`：scope 契约与实现对齐
- schema 修复代理：补齐 `detect_matlab_toolboxes` 缺失的 `properties`；给 6 个内置工具描述
  追加实测的 TIMEOUT 语义与续行陷阱说明（只增不改、幂等）
- 许可：LICENSE 收敛为纯 MIT 正文，范围与排除项迁入 NOTICE；官方二进制另立声明
