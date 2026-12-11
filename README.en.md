# matlab-mcp-extensions

[简体中文](README.md) | [English](README.en.md)

[![tools](https://img.shields.io/badge/tools-37%20(5%2B32)-blue)](#highlights)
[![base](https://img.shields.io/badge/official-v0.17.0-green)](https://github.com/matlab/matlab-mcp-server/releases)
[![matlab](https://img.shields.io/badge/MATLAB-R2025a-orange)](#requirements)
[![license](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)
[![tests](https://img.shields.io/badge/proxy%20suite-66%2F66-brightgreen)](#verification)

An **extension layer** for the official [MATLAB MCP Server](https://github.com/matlab/matlab-mcp-server) (MathWorks).

Zero changes to official code or the official binary (the one exception is upstream #130's
session-local runtime copy: the proxy rewrites the fixed editor keys in `mcpEval.m` before it is
loaded; the exe and sources are untouched). Tools are registered purely through the
`--extension-file` mechanism, which grows the tool surface from 5 built-in tools to **37**
(5 built-in + 32 extensions): async jobs, parameter sweeps, Simulink modelling and simulation,
GPU sampling, file operations, figure capture, session checkpoints, code-quality gates and a
certifiable test pipeline.

```
┌────────────────┐   stdio JSON-RPC   ┌──────────────────────────┐   stdio   ┌───────────────┐
│  MCP client    │ ◄────────────────► │ mcp-schema-fix-proxy.mjs │ ◄────────► │ official exe  │
│ (any host)     │   37 tools visible  │ schema repair + guard    │           │  v0.17.0      │
└────────────────┘                     └──────────────────────────┘           └───────┬───────┘
                                                                                     │
                                        extensions/mcp-jobs.json      ◄──────────────┤
                                        extensions/mcp-qa-tools.json  ◄──────────────┤
                                                                                     ▼
                                                                              ┌───────────────┐
                                                                              │    MATLAB     │
                                                                              └───────────────┘
```

## Capability overview (37 = 5 built-in + 32 extensions)

| Capability block | Tools |
|---|---|
| Official built-in (5) | `evaluate_matlab_code` · `run_matlab_file` · `run_matlab_test_file` · `check_matlab_code` · `detect_matlab_toolboxes` |
| Async jobs & sweeps (9) | `submit_job` · `submit_sweep` · `sweep_status` · `cancel_sweep` · `job_status` · `list_jobs` · `cancel_job` · `eval_async` · `evaluate_logged` |
| Files & variables (2) | `file_op` (14 actions in one tool: read/write/append/hash/list/tail/exists/stat/mkdir/copy/delete/json/find/sub) · `get_variable` |
| Graphics & session (5) | `capture_figure` · `capture_app` · `list_ui` · `session_info` · `session_reset` |
| Code quality & testing (9) | `run_tests` · `check_code_tree` · `code_refresh` · `suite_run` · `suite_status` · `steps_run` · `longrun_preflight` · `resolve_capability` · `env_report` |
| Simulink & GPU (7) | `sl_build` · `sl_sim` · `sl_compare` · `gpu_probe` · `gpu_mc` · `enable_checkpoint` · `restore_checkpoint` |

## Highlights

- **Evidence-oriented output.** Every tool returns facts you can check, not a claim that something
  happened: jobs persist `done.json` / `run.log`; test suites report tree digests and two independent
  accounts (files on disk, cases executed); simulations come with a self-check of the captured signal
  (n / min / max / mean); file writes return a SHA-256; sweeps account planned / submitted / skipped.
  Tools also refuse to overstate: `suite_run` will not certify coverage without a `counts.json` to
  prove it, and `submit_sweep` reports `SWEEP_SUBMIT_FAILED` when nothing was queued.
- **Garbage input is named at the entrance.** `file_op` validates opts keys per action (a misused key
  gets a WARNING naming it, never silent absorption); empty slots / an all-`'[]'` payload in a sweep
  parameter array are rejected into `skipped` instead of becoming no-op jobs that "finished" with
  empty output; `submit_job` trial-parses `paramsJson` at submit time, so bad JSON no longer burns a
  full queue cycle before dying.
- **Long-run friendly.** The `eval_async` + `job_status` async flow, `suite_run` sharding with a time
  budget and resume-by-`runId`, and `mcp_budget_guard` early warnings all exist so that no single call
  can wedge the whole session.
- **Schema-repair proxy.** `mcp-schema-fix-proxy.mjs` is an optional stdio JSON-RPC proxy that fills in
  schema gaps in the official binary for strict AI providers and appends measured timeout semantics to
  built-in tool descriptions. Append-only, idempotent, and unmodified frames pass through byte-for-byte
  (design and safety boundaries: [SCHEMA-FIX-README.md](SCHEMA-FIX-README.md), Chinese).
- **Engine-occupancy guard** (same proxy). When the previous call has been in flight past a threshold,
  a new call returns a diagnosis immediately instead of queueing for a timeout, and logs a
  CALL / SLOW / REFUSED ledger to `extensions/logs/proxy_calls.log`. It breaks the first link of the
  chain "client timeout → client restarts server → watchdog kills MATLAB".
- **Cross-process mcpEval isolation** (same proxy, for upstream #130). With several
  `--matlab-session-mode=new` servers evaluating at the same time, the upstream `mcpEval.m` uses a
  fixed `requestId`/`editorId`, so different MATLAB processes share one Live Editor document; measured
  9 of 12 concurrent calls executed another server's code. The proxy rewrites the three fixed keys in
  the session-local copy to a per-file unique id before the greeting loads it (200ms watch), with
  atomic replacement. Measured 0 cross-talk for separate and shared log folders. `MC_EVAL_ISOLATION=0`
  disables it; the exe is untouched and each session regenerates its copy, so the patch is per session.

## Requirements

- MATLAB R2025a or newer
- Official `matlab-mcp-server` **v0.17.0** windows-x64
  (SHA-256 `127f40b9d1600c50b001f8b591e677d51c0f757d33deecdf1f5c6552ae5cfbb4`;
  acceptance records: [UPGRADE-0.17.0-REPORT.md](UPGRADE-0.17.0-REPORT.md),
  [UPGRADE-0.16.0-REPORT.md](UPGRADE-0.16.0-REPORT.md), Chinese)
- Any MCP client that supports `--extension-file` custom tools
- Optional: Node.js 18+ (to run the schema-repair proxy and its regression suites)

## Quick start

1. Obtain the official exe (this repository does not redistribute it) and place it anywhere.
2. Launch the official server with both registries:

   ```console
   matlab-mcp-server-windows-x64.exe \
     --matlab-root=<MATLAB install dir> \
     --extension-file=<this repo>/extensions/mcp-jobs.json \
     --extension-file=<this repo>/extensions/mcp-qa-tools.json
   ```

3. (Recommended) Wrap the server with the proxy to get schema repair and the occupancy guard:

   ```console
   node mcp-schema-fix-proxy.mjs -- <the server command above>
   ```

4. After the client reconnects, all 32 extension tools sit alongside the 5 built-in ones (37 total).

### Client configuration example

```json
{
  "mcpServers": {
    "matlab": {
      "type": "stdio",
      "command": "<absolute path to node>",
      "args": [
        "<this repo>/mcp-schema-fix-proxy.mjs",
        "--",
        "<absolute path to official exe>",
        "--matlab-root=<MATLAB install dir>",
        "--initialize-matlab-on-startup=false",
        "--disable-telemetry=true",
        "--log-folder=<this repo>/extensions/logs/server",
        "--extension-file=<this repo>/extensions/mcp-jobs.json",
        "--extension-file=<this repo>/extensions/mcp-qa-tools.json"
      ],
      "env": { "MC_WEDGE_AFTER_MS": "110" },
      "timeoutMs": 120000
    }
  }
}
```

> Set `MC_WEDGE_AFTER_MS` slightly **below the client's per-call timeout**: the threshold means
> "past the client's timeout point, so this is a wedge". Use the default 55 s when the client times out
> at 60 s, and 110 s when it times out at 120 s.
>
> `--log-folder` pointing into the repo is **deliberate**: the watchdog socket lives in the log folder,
> and the default AppData location can fail with "access denied for socket file" in some environments
> (upstream issues #37/#125/#117/#40). `logs/` is `.gitignore`d and will not pollute the repo.

## Repository layout

```
extensions/
  functions/*.m        32 tool implementations + 28 shared helpers (60 .m files total)
  mcp-jobs.json        registry 1 (jobs/sweeps/files/variables/graphics/checkpoints/GPU, 16 tools)
  mcp-qa-tools.json    registry 2 (session/testing/Simulink/environment/pipeline, 16 tools)
  tools/*.js           registry maintenance scripts
  v10_fixture/         reproducible test fixture
  docs/                measurement and acceptance records
mcp-schema-fix-proxy.mjs       schema-repair proxy + occupancy guard + #130 session isolation
proxy.test.mjs                 schema-repair unit tests (26)
proxy-backpressure.test.mjs    backpressure / frame-loss / exit-race regression (17)
proxy-wedgeguard.test.mjs      guard unit tests + real proxy process integration (15)
proxy-eval-isolation.test.mjs  #130 isolation: key rewrite / shared-folder uniqueness / watch timing (8)
CHANGELOG.md                   changes and measured conclusions, by date
UPGRADE-0.16.0-REPORT.md       0.16.0 upgrade and adaptation report (historical)
UPGRADE-0.16.2-REPORT.md       0.16.2 acceptance + full upstream-issue retest (historical, Chinese)
UPGRADE-0.17.0-REPORT.md       0.17.0 acceptance + #130 fix + issue retest (Chinese)
SCHEMA-FIX-README.md           proxy design, root-cause evidence, safety boundaries
```

## Verification

```console
# Four proxy regression suites (66 checks total)
node proxy.test.mjs
node proxy-backpressure.test.mjs
node proxy-wedgeguard.test.mjs
node proxy-eval-isolation.test.mjs

# Live self-check: start the official exe, handshake, report schema defects before/after
# (production args such as --extension-file are required, otherwise only the 5 built-in
# tools are visible)
node mcp-schema-fix-proxy.mjs --probe -- <official exe> [original args...]
```

Tool behaviour on the MATLAB side is regression-tested by the tools themselves: `check_code_tree`
lints the whole tree (the 60 `.m` files must stay at 0 errors), `run_tests` runs test files
(and never reports an empty suite as green), `suite_run` performs a budgeted, tree-fingerprinted,
certifiable full-suite run, and `steps_run` executes a fixed-order closeout pipeline. Handy numeric
anchors: `sl_sim` (Sine→Gain=2, StopTime=1) peaks at max=2·sin(1)≈1.68294; `gpu_mc` (u² mapping)
converges to mean≈1/3≈0.3331; sweeps over [1][2][3] reconcile to squares 1/4/9; `get_variable`
emits int64 values beyond 2^53 as exact decimal strings.

## Known boundaries & measured semantics

- **Since 0.17.0 the default display mode is still `desktop`**: figures survive across calls out of the box
  (at the cost of a visible MATLAB desktop window); pass an explicit
  `--matlab-display-mode=nodesktop` for the headless semantics, where `capture_figure` /
  `capture_app` / `list_ui` report `[<tool>:noFiguresNodesktop]` with two concrete remedies instead
  of a bare "No open figures".
- **The proxy cannot prevent the exe's watchdog cleanup.** With `--matlab-session-mode=new` the
  official exe terminates the MATLAB process it started when the server closes; re-verified on
  0.17.0 (unchanged). In `auto`/`existing` attach mode the shared MATLAB now survives the server
  closing. The occupancy guard exists precisely to break the first link of the chain
  "client timeout → client restarts server → watchdog kills MATLAB".
- **Attach prerequisites (`existing` / `auto`)**: run `shareMATLABSession()` from the official
  toolbox inside MATLAB first (it writes `%APPDATA%\MathWorks\MATLAB MCP Server\v1\sessionDetails.json`
  with the current connector certificate), keep MATLAB idle (a `pause`/long loop makes calls queue),
  and do not pass `matlab-root` / `initial-working-folder` / `matlab-display-mode` to the server.
  Evidence in the 0.17.0 report (Chinese).
- **`check_code_tree` grades severity with `checkcode(...,'-severity')`** (measured scale: 0=info,
  1=warning, 3=error). On a release without that option it falls back to keyword grading and prints a
  `NOTE` saying the basis was downgraded.
- **Measured semantics**: on 0.17.0 an `evaluate_matlab_code` block missing `end` behaves differently
  by display mode — in `nodesktop` it errors immediately with `至少缺少一个 END` (a bare `end`
  afterwards is rejected as `非法使用保留关键字`; just send new code); in `desktop` (the default) it
  stays in continuation mode: empty content, and sending a bare `end` executes the buffered block and
  recovers. Neither mode wedges the session. `evaluate_logged`'s `code` parameter is single-line —
  multi-line code goes through `codeFile` (or `@@NL@@` markers); `resolve_capability` expects
  **function names** (`parpool`, `lhsdesign`, …), not product names — a product name is reported
  MISSING.

## License & attribution

**The original code in this repository is MIT-licensed** (see [LICENSE](LICENSE), plain MIT text).
The exact scope and exclusions are spelled out in [NOTICE](NOTICE).

**The official MATLAB MCP Server binary is not part of this repository and is NOT MIT.**

- Copyright 2025-2026 The MathWorks, Inc. All rights reserved.
- Licence: a MathWorks custom licence (BSD-3-Clause-style conditions plus an extra restriction);
  the complete text is reproduced verbatim in [LICENSE-MathWorks.md](LICENSE-MathWorks.md).
- Clause 3: the software and all modifications or derivatives are licensed to you solely for use
  in conjunction with MathWorks products and service offerings.

This repository contains no official binary (it is matched by `.gitignore`) and modifies no official
code. See [NOTICE](NOTICE) for the full declaration and the three-layer licence table.

MATLAB, Simulink, and MathWorks are trademarks of The MathWorks, Inc. This project is not
affiliated with, endorsed by, or supported by The MathWorks, Inc.
