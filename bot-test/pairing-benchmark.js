'use strict'
/*
 * Measures portal building together with Nether pairing on a throwaway Paper server (console only, no bots):
 * how long the server thread is held up, how long the whole batch takes, and how much memory is in use afterwards.
 *
 *   node pairing-benchmark.js --label before --jar <plugin jar> --version 1.21.11 [--sizes 10,30,50,100] [--spacing 200]
 *
 * It runs one fresh world per size, so every Nether chunk has to be generated. The probe sends the vanilla "list"
 * command every 50 ms and records how long each answer takes: a server thread that waits for chunks answers late.
 * Needs PD_ACCEPT_EULA=true and PD_JAVA21 or PD_JAVA25 for the matching Paper build in PD_COMPAT_HOME/cache.
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { TestServer } = require('./lib/server')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback
}

const LABEL = opt('label', 'run')
const JAR = path.resolve(opt('jar', path.join(__dirname, '..', 'build', 'libs')))
const VERSION = opt('version', '1.21.11')
const SIZES = opt('sizes', '10,30,50,100').split(',').map(Number)
const SPACING = +opt('spacing', 48)
const HOME = process.env.PD_COMPAT_HOME || path.join(__dirname, '..', '..', 'mc-compat')
const PORT = +opt('port', 25595)
const REPORT = path.join(__dirname, 'reports')
const JAVA = (+VERSION.split('.')[0] >= 26 ? process.env.PD_JAVA25 : process.env.PD_JAVA21) || 'java'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const log = (...a) => console.log('[pairing]', ...a)
const body = l => l.replace(/^\[[^\]]*\]: /, '')

function paperJar () {
  const found = fs.readdirSync(path.join(HOME, 'cache')).filter(f => f.startsWith(`paper-${VERSION}-`)).sort().pop()
  if (!found) throw new Error('No Paper jar for ' + VERSION + ' in ' + path.join(HOME, 'cache'))
  return path.join(HOME, 'cache', found)
}

function pluginJar () {
  if (!fs.statSync(JAR).isDirectory()) return JAR
  return path.join(JAR, fs.readdirSync(JAR).filter(f => /^PortalDirector-[\d.]+\.jar$/.test(f)).sort().pop())
}

function freshServer (size) {
  const dir = path.join(HOME, 'bench-pairing', `${LABEL}-${VERSION}-${size}`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(path.join(dir, 'plugins'), { recursive: true })
  fs.copyFileSync(paperJar(), path.join(dir, 'server.jar'))
  fs.copyFileSync(pluginJar(), path.join(dir, 'plugins', path.basename(pluginJar())))
  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=' + (process.env.PD_ACCEPT_EULA === 'true') + '\n')
  fs.writeFileSync(path.join(dir, 'server.properties'), [
    'server-ip=127.0.0.1', 'server-port=' + PORT, 'online-mode=false', 'level-seed=pairing-bench', 'view-distance=2',
    'simulation-distance=2', 'spawn-protection=0', 'allow-nether=true', 'enable-command-block=false', 'max-tick-time=-1', 'level-type=minecraft\\:normal'
  ].join('\n') + '\n')
  return dir
}

function heapMb (srv) {
  try {
    const bin = path.dirname(JAVA)
    execFileSync(path.join(bin, 'jcmd.exe'), [String(srv.proc.pid), 'GC.run'], { encoding: 'utf8', timeout: 30000 })
    const out = execFileSync(path.join(bin, 'jcmd.exe'), [String(srv.proc.pid), 'GC.heap_info'], { encoding: 'utf8', timeout: 20000 })
    const m = out.match(/used (\d+)K/)
    return m ? Math.round(+m[1] / 1024) : null
  } catch (e) { return null }
}

const percentile = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null

async function runSize (size) {
  const dir = freshServer(size)
  const srv = new TestServer({ dir, jar: 'server.jar', memory: '2500M' })
  process.env.PD_JAVA = JAVA
  const t0 = performance.now()
  srv.start()
  await srv.waitForLine(/Done \(/, 300000, 0, 'server start')
  const start = Math.round(performance.now() - t0)
  const command = c => srv.command(c)

  command('pd set max-portals 1000')
  await sleep(500)

  // The Overworld land is generated first, so the batch measures the plugin and the Nether, not Overworld generation.
  const side = Math.ceil(Math.sqrt(size))
  const reach = side * SPACING + 32
  for (let x = -16; x <= reach; x += 80) {
    for (let z = -16; z <= reach; z += 80) {
      const m = srv.lines.length
      command(`forceload add ${x} ${z} ${Math.min(x + 79, reach)} ${Math.min(z + 79, reach)}`)
      await srv.waitForLine(/Marked (?:chunk|\d+ chunks)|Too many chunks/, 900000, m, 'forceload')
    }
  }
  command('forceload remove all')
  await sleep(20000)
  const from = srv.lines.length

  // The probe: how late the vanilla "list" answer comes while the batch runs.
  const latencies = []
  const slow = []
  const tProbe = performance.now()
  let probing = true
  const probe = (async () => {
    while (probing) {
      const mark = srv.lines.length
      const t = performance.now()
      command('list')
      try {
        await srv.waitForLine(/There are \d+ of a max/, 60000, mark, 'list')
        latencies.push(performance.now() - t)
        if (performance.now() - t > 1000) slow.push([Math.round(t - tProbe), Math.round(performance.now() - t)])
      } catch (e) { latencies.push(60000) }
      await sleep(50)
    }
  })()

  const t1 = performance.now()
  for (let i = 0; i < size; i++) {
    const x = (i % side) * SPACING
    const z = Math.floor(i / side) * SPACING
    command(`pd create portal pb${i} ${x} 110 ${z} north world`)
  }

  const linked = () => srv.lines.slice(from).filter(l => / is linked to the Nether portal at /.test(l)).length
  const failed = () => srv.lines.slice(from).filter(l => /\[PD\]/.test(l) && !/Portal pb\d+ built at| is linked to the Nether portal at |is now/.test(l)).length
  const deadline = performance.now() + 15 * 60 * 1000
  const stamps = []
  let seen = 0
  while (linked() + failed() < size && performance.now() < deadline) {
    const n = linked()
    for (let k = seen; k < n; k++) stamps.push(Math.round(performance.now() - t1))
    seen = n
    await sleep(200)
  }
  const batchMs = Math.round(performance.now() - t1)
  probing = false
  await probe

  const tickText = await (async () => {
    const m = srv.lines.length
    command('tick query')
    await sleep(500)
    return srv.lines.slice(m).map(body).join('\n')
  })()
  const p99 = tickText.match(/P99: ([\d.]+)ms/)
  const avg = tickText.match(/Average time per tick: ([\d.]+)ms/)
  const heap = heapMb(srv)
  const lines = srv.lines.slice(from)
  const result = {
    size,
    startMs: start,
    linked: linked(),
    failed: failed(),
    batchMs,
    firstLinkedMs: stamps[0] ?? null,
    perPortalMs: size ? Math.round(batchMs / size) : null,
    probe: { samples: latencies.length, medianMs: Math.round(percentile(latencies, 0.5)), p95Ms: Math.round(percentile(latencies, 0.95)), maxMs: Math.round(Math.max(0, ...latencies)), over1sAtMsAndLength: slow },
    tickAvgMsAfter: avg ? +avg[1] : null,
    tickP99MsAfter: p99 ? +p99[1] : null,
    heapMbAfter: heap,
    watchdogDumps: lines.filter(l => /has not responded for/.test(l)).length,
    pluginErrors: lines.filter(l => /ERROR|Exception/.test(l) && /PortalDirector|portaldirector/i.test(l)).length
  }

  command('save-all flush')
  await sleep(3000)
  const stopped = await srv.stop(90000)
  result.stoppedCleanly = stopped === 0
  result.dataDir = path.join(dir, 'plugins', 'PortalDirector')
  return result
}

async function main () {
  fs.mkdirSync(REPORT, { recursive: true })
  const out = { label: LABEL, version: VERSION, jar: path.basename(pluginJar()), spacing: SPACING, when: new Date().toISOString(),
    machine: { cpus: os.cpus().length, cpuModel: os.cpus()[0].model, totalMemGb: +(os.totalmem() / 2 ** 30).toFixed(1) },
    note: 'console-driven; the "list" probe latency is how long the server thread took to answer a trivial command during the batch', runs: [] }
  for (const size of SIZES) {
    log('size', size)
    const r = await runSize(size)
    log(JSON.stringify(r))
    out.runs.push(r)
    fs.writeFileSync(path.join(REPORT, `pairing-${LABEL}-${VERSION}.json`), JSON.stringify(out, null, 2))
  }
}

main().catch(e => { console.error(e); process.exit(1) })
