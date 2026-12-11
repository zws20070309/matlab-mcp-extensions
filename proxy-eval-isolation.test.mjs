// #130 跨进程 mcpEval 隔离的回归测试：
//   - 纯函数：固定 editor 键替换、幂等、非法 ID 拒绝
//   - 目录扫描：共享 log 目录下不同会话得到不同隔离 ID（不能共用）
//   - 真实代理进程：假服务器在首个 tools/call 时才落盘会话目录，代理的 200ms
//     watch 必须在调用返回前把副本改好
// 运行：node proxy-eval-isolation.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { patchMcpEvalSource, isolateSessionMcpEval, listMcpEvalFiles } from './mcp-schema-fix-proxy.mjs'

let passed = 0
const failures = []
function check(name, fn) {
  try {
    fn(); passed += 1; console.log(`  PASS  ${name}`)
  } catch (error) {
    failures.push({ name, message: error?.message ?? String(error) })
    console.log(`  FAIL  ${name}`)
    console.log(`        → ${error?.message ?? error}`)
  }
}
async function checkAsync(name, fn) {
  try {
    await fn(); passed += 1; console.log(`  PASS  ${name}`)
  } catch (error) {
    failures.push({ name, message: error?.message ?? String(error) })
    console.log(`  FAIL  ${name}`)
    console.log(`        → ${error?.message ?? error}`)
  }
}

const SRC = `function results = mcpEval(code)
    fileToShowErrors = 'matlab_mcp_server';
    request = struct('requestId', 'matlab_mcp_server', 'editorId', 'matlab_mcp_server');
end
`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function makeLog() {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-isolation-test-'))
  for (const name of ['matlab-session-1-1', 'matlab-session-2-2']) {
    const p = join(dir, name, '+matlab_mcp')
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'mcpEval.m'), SRC, 'utf8')
  }
  return dir
}

console.log('patchMcpEvalSource')
check('替换全部 3 处固定键', () => {
  const { source, changed } = patchMcpEvalSource(SRC, 'matlab_mcp_server_mcpfix_x')
  assert.equal(changed, 3)
  assert.equal((source.match(/'matlab_mcp_server'/g) || []).length, 0)
  assert.equal((source.match(/matlab_mcp_server_mcpfix_x/g) || []).length, 3)
})
check('幂等：第二次零改动', () => {
  const once = patchMcpEvalSource(SRC, 'matlab_mcp_server_mcpfix_x').source
  const twice = patchMcpEvalSource(once, 'matlab_mcp_server_mcpfix_y')
  assert.equal(twice.changed, 0)
  assert.equal(twice.source, once)
})
check('非法隔离 ID 拒绝', () => {
  assert.throws(() => patchMcpEvalSource(SRC, "x'; rm -rf /; '"))
})
check('没有固定键的文件原样返回', () => {
  const { changed } = patchMcpEvalSource('disp(1)\n', 'matlab_mcp_server_mcpfix_x')
  assert.equal(changed, 0)
})

console.log('\nisolateSessionMcpEval（共享 log 目录）')
check('两个会话副本得到不同的隔离 ID', () => {
  const log = makeLog()
  const r = isolateSessionMcpEval(log, 'matlab_mcp_server_mcpfix_probe')
  assert.equal(r.patched, 2)
  assert.equal(listMcpEvalFiles(log).length, 2)
  const ids = listMcpEvalFiles(log).map((f) => /matlab_mcp_server_mcpfix_[A-Za-z0-9_]+/.exec(readFileSync(f, 'utf8'))[0])
  assert.equal(new Set(ids).size, 2, `不同会话不能共用 ID: ${ids.join(',')}`)
})
check('已补丁的文件不重复改写', () => {
  const log = makeLog()
  isolateSessionMcpEval(log, 'matlab_mcp_server_mcpfix_probe')
  const before = listMcpEvalFiles(log).map((f) => readFileSync(f, 'utf8'))
  const again = isolateSessionMcpEval(log, 'matlab_mcp_server_mcpfix_other')
  assert.equal(again.patched, 0)
  assert.deepEqual(listMcpEvalFiles(log).map((f) => readFileSync(f, 'utf8')), before)
})
check('缺失 log 目录安全返回', () => {
  const r = isolateSessionMcpEval(join(tmpdir(), 'mcp-isolation-does-not-exist-xyz'), 'matlab_mcp_server_mcpfix_probe')
  assert.equal(r.patched, 0)
})

console.log('\n真实代理进程 × 假服务器（watch 时序）')
await checkAsync('会话目录在首个 tools/call 时落盘，代理在应答前完成补丁', async () => {
  const base = mkdtempSync(join(tmpdir(), 'mcp-isolation-proxy-'))
  const log = join(base, 'logs')
  mkdirSync(log, { recursive: true })
  const session = join(log, 'matlab-session-9-9', '+matlab_mcp')
  // 假服务器：收到 tools/call 才创建会话目录与 mcpEval.m，等 1200ms 再回复。
  // 代理的 watch 间隔 200ms，必须在回复之前把文件补好。
  const fake = `
    const { mkdirSync, writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    const session = ${JSON.stringify(session)};
    const src = ${JSON.stringify(SRC)};
    process.stdin.setEncoding('utf8');
    let buf = '';
    process.stdin.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\\n')) !== -1) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.method === 'tools/call') {
          mkdirSync(session, { recursive: true });
          writeFileSync(join(session, 'mcpEval.m'), src);
          setTimeout(() => {
            process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'done' }] } }) + '\\n');
          }, 1200);
        } else if (m.id !== undefined) {
          process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) + '\\n');
        }
      }
    });
  `
  const proxy = spawn(process.execPath, ['mcp-schema-fix-proxy.mjs', '--', process.execPath, '-e', fake, '--',
    `--log-folder=${log}`], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, MC_EVAL_ISOLATION: '1' },
  })
  const events = []
  let errText = ''
  proxy.stderr.on('data', (c) => { errText += c.toString('utf8') })
  let buf = ''
  proxy.stdout.on('data', (c) => {
    buf += c.toString('utf8')
    let i
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1)
      try { events.push(JSON.parse(line)) } catch { /* 空行 */ }
    }
  })
  try {
    proxy.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} })}\n`)
    await sleep(300)
    proxy.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'evaluate_matlab_code', arguments: {} } })}\n`)
    await sleep(700) // 应答还有 ~500ms 才到，此时补丁应已生效
    const file = join(session, 'mcpEval.m')
    assert.ok(existsSync(file), `假服务器应已创建 mcpEval.m; proxy stderr=${errText.slice(-400)}`)
    const text = readFileSync(file, 'utf8')
    assert.ok(text.includes('matlab_mcp_server_mcpfix_'), `补丁尚未生效: ${text.slice(0, 120)}`)
    await sleep(900)
    const done = events.find((e) => e.id === 1)
    assert.ok(done, 'tools/call 应有应答')
    assert.equal(done.result.content[0].text, 'done')
  } finally {
    try { proxy.kill() } catch {}
  }
})

console.log(`\n${passed}/${passed + failures.length} 通过。`)
if (failures.length > 0) {
  console.log('失败清单：')
  for (const f of failures) console.log(`  - ${f.name}: ${f.message}`)
  process.exitCode = 1
}