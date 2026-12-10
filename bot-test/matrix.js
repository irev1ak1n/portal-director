'use strict'
/*
 * Runs live suites against many Paper versions, one at a time, each in its own folder on its own free localhost port.
 *
 *   node matrix.js                          the compat suite on every version
 *   node matrix.js 1.20 26.3                only these versions
 *   node matrix.js --suites groups,takes    other suites ("all" for every suite)
 */
const { spawn, execFileSync } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { TestServer } = require('./lib/server')

const ROOT = path.resolve(__dirname, '..')
const HOME = path.resolve(process.env.PD_COMPAT_HOME || path.join(ROOT, '..', 'mc-compat'))
const VERSIONS = require('./versions.json')
const ALL_SUITES = ['compat', 'arena', 'enrollment', 'facing', 'groups', 'layout', 'names', 'nether-link', 'preview', 'reveal',
  'sequence', 'simplify', 'sky-army', 'takes', 'target']
const SUITE_TIMEOUT = 25 * 60 * 1000

function arguments_ () {
  const args = process.argv.slice(2)
  const versions = []
  let suites = ['compat']

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--suites') {
      const value = args[++i]
      suites = value === 'all' ? ALL_SUITES : value.split(',')
    } else if (VERSIONS[args[i]]) {
      versions.push(args[i])
    } else {
      throw new Error('Unknown version or option: ' + args[i])
    }
  }

  return { versions: versions.length ? versions : Object.keys(VERSIONS), suites }
}

function findJava (major) {
  const given = process.env['PD_JAVA' + major]
  if (given) return given

  const roots = [path.join(HOME, 'jdks'), path.join(os.homedir(), '.jdks'), path.join(os.homedir(), '.gradle', 'jdks')]
  const name = new RegExp(`(^|[^0-9.])${major}([.+_-]|$)`)

  for (const root of roots) {
    if (!fs.existsSync(root)) continue

    for (const dir of fs.readdirSync(root)) {
      const java = path.join(root, dir, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
      if (name.test(dir) && fs.existsSync(java)) return java
    }
  }

  throw new Error(`No Java ${major} found. Set PD_JAVA${major} to its java executable.`)
}

async function paperJar (version) {
  const { build } = VERSIONS[version]
  const file = path.join(HOME, 'cache', `paper-${version}-${build}.jar`)
  if (fs.existsSync(file)) return file

  const headers = { 'User-Agent': 'plugin-compat-matrix/1.0' }
  const info = await (await fetch(`https://fill.papermc.io/v3/projects/paper/versions/${version}/builds/${build}`, { headers })).json()
  const download = info.downloads['server:default']
  const bytes = Buffer.from(await (await fetch(download.url, { headers })).arrayBuffer())
  const sha = crypto.createHash('sha256').update(bytes).digest('hex')
  if (sha !== download.checksums.sha256) throw new Error('Checksum mismatch for Paper ' + version)

  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
  return file
}

/** The newest WorldEdit for this version, or the one pinned for servers whose Java is too old for it. */
async function worldEditJar (version) {
  const pinned = VERSIONS[version].worldedit
  const headers = { 'User-Agent': 'plugin-compat-matrix/1.0' }
  const releases = await (await fetch('https://api.modrinth.com/v2/project/worldedit/version', { headers })).json()
  const usable = releases.filter(r => r.game_versions.includes(version) && r.loaders.some(l => l === 'paper' || l === 'bukkit'))
  const chosen = pinned
    ? usable.find(r => r.version_number === pinned)
    : usable.find(r => r.version_type === 'release') || usable[0]
  if (!chosen) return null

  const download = chosen.files.find(f => f.primary) || chosen.files[0]
  const file = path.join(HOME, 'cache', download.filename)
  if (fs.existsSync(file)) return file

  const bytes = Buffer.from(await (await fetch(download.url, { headers })).arrayBuffer())
  if (crypto.createHash('sha512').update(bytes).digest('hex') !== download.hashes.sha512) {
    throw new Error('Checksum mismatch for ' + download.filename)
  }

  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, bytes)
  return file
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer()
  probe.on('error', reject)
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => resolve(port))
  })
})

function pluginJar () {
  const libs = path.join(ROOT, 'build', 'libs')
  const jars = fs.readdirSync(libs).filter(f => /^PortalDirector-[\d.]+\.jar$/.test(f))
  if (jars.length !== 1) throw new Error('Expected exactly one plugin jar in build/libs, found ' + jars.length)
  return path.join(libs, jars[0])
}

function prepare (version, paper, port, { level = 'flat', worldEdit = null } = {}) {
  const dir = path.join(HOME, 'servers', version)
  const plugins = path.join(dir, 'plugins')
  fs.mkdirSync(plugins, { recursive: true })

  fs.copyFileSync(paper, path.join(dir, 'server.jar'))
  for (const old of fs.readdirSync(plugins)) {
    if (/^(PortalDirector|worldedit).*\.jar$/i.test(old)) fs.rmSync(path.join(plugins, old))
  }
  if (worldEdit) fs.copyFileSync(worldEdit, path.join(plugins, path.basename(worldEdit)))
  fs.copyFileSync(pluginJar(), path.join(plugins, path.basename(pluginJar())))
  for (const world of ['world', 'world_nether', 'world_the_end', path.join('plugins', 'PortalDirector')]) {
    fs.rmSync(path.join(dir, world), { recursive: true, force: true })
  }

  fs.writeFileSync(path.join(dir, 'eula.txt'), 'eula=true\n')
  fs.writeFileSync(path.join(dir, 'server.properties'), [
    'server-ip=127.0.0.1', `server-port=${port}`, 'online-mode=false', 'enforce-secure-profile=false',
    `level-type=minecraft\\:${level}`, 'level-seed=portaltest', 'generate-structures=false', 'difficulty=peaceful',
    'spawn-protection=0', 'white-list=false', 'view-distance=6', 'simulation-distance=4', 'max-players=60', 'pause-when-empty-seconds=-1',
    'spawn-monsters=false', 'spawn-animals=false', 'spawn-npcs=false', 'motd=compat test (localhost only)', ''
  ].join('\n'))

  return dir
}

/** The first start downloads the vanilla server and libraries, which must not count against a suite. */
async function warmUp (dir, java) {
  process.env.PD_JAVA = java
  const server = new TestServer({ dir, jar: 'server.jar' }).start()

  try {
    await server.waitForLine(/Done \(/, 15 * 60 * 1000, 0, 'first start')
  } finally {
    await server.stop()
    fs.writeFileSync(path.join(dir, 'first-start.log'), server.lines.join('\n'))
  }
}

function runSuite (suite, env, logFile) {
  return new Promise(resolve => {
    const started = Date.now()
    const child = spawn(process.execPath, [path.join(__dirname, suite + '-test.js')], { cwd: __dirname, env })
    let output = ''
    child.stdout.on('data', d => { output += d })
    child.stderr.on('data', d => { output += d })

    const timer = setTimeout(() => {
      output += '\nTIMED OUT\n'
      killTree(child.pid)
    }, SUITE_TIMEOUT)

    child.on('exit', code => {
      clearTimeout(timer)
      fs.writeFileSync(logFile, output)
      const lines = output.split(/\r?\n/)
      resolve({
        suite,
        exit: code,
        passed: lines.filter(l => /^\s+PASS /.test(l)).length,
        failed: lines.filter(l => /^\s+FAIL /.test(l)).map(l => l.trim()),
        skipped: lines.filter(l => l.includes('  SKIP  ')).length,
        seconds: Math.round((Date.now() - started) / 1000)
      })
    })
  })
}

function killTree (pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    else process.kill(pid, 'SIGKILL')
  } catch (e) { /* already gone */ }
}

function pluginProblems (logFile) {
  if (!fs.existsSync(logFile)) return []

  return fs.readFileSync(logFile, 'utf8').split('\n')
    .filter(l => /(ERROR|SEVERE)\]|Exception|NoSuchMethodError|NoClassDefFoundError|IncompatibleClassChange|UnsupportedClassVersion|Could not (load|pass)/.test(l))
    .filter(l => /portaldirector/i.test(l))
}

async function main () {
  const { versions, suites } = arguments_()
  if (process.env.PD_ACCEPT_EULA !== 'true') {
    throw new Error('Set PD_ACCEPT_EULA=true to accept the Minecraft EULA for these throwaway servers.')
  }

  const results = path.join(HOME, 'results')
  fs.mkdirSync(results, { recursive: true })
  let bad = 0

  for (const version of versions) {
    const out = path.join(results, version)
    fs.mkdirSync(out, { recursive: true })

    try {
      const config = VERSIONS[version]
      const java = findJava(config.java)
      const port = await freePort()
      const dir = prepare(version, await paperJar(version), port)
      await warmUp(dir, java)

      for (const suite of suites) {
        const consoleLog = path.join(out, suite + '-server.log')
        fs.rmSync(consoleLog, { force: true })
        // The compatibility suites expect a flat world; the older feature suites were written for normal terrain.
        const options = { level: suite === 'compat' || suite === 'arena' ? 'flat' : 'normal' }
        if (suite === 'arena') {
          options.worldEdit = await worldEditJar(version)
          if (!options.worldEdit) {
            console.log(`SKIP ${version.padEnd(8)} arena        no WorldEdit has been published for this version`)
            continue
          }
        }
        prepare(version, await paperJar(version), port, options)

        const env = {
          ...process.env,
          PD_SERVER_DIR: dir,
          PD_SERVER_JAR: 'server.jar',
          PD_PORT: String(port),
          PD_BOT_VERSION: config.client || '',
          PD_MC_VERSION: version,
          PD_JAVA: java,
          PD_LOG: consoleLog
        }
        const result = await runSuite(suite, env, path.join(out, suite + '-output.log'))
        result.problems = pluginProblems(consoleLog)
        result.version = version
        fs.writeFileSync(path.join(out, suite + '.json'), JSON.stringify(result, null, 2))

        const ok = result.exit === 0 && result.problems.length === 0
        if (!ok) bad++
        console.log(`${ok ? 'OK  ' : 'FAIL'} ${version.padEnd(8)} ${suite.padEnd(12)} ${result.passed} passed, ` +
          `${result.failed.length} failed, ${result.skipped} sections skipped, ${result.problems.length} log problems, ${result.seconds}s`)
        for (const line of result.failed.slice(0, 5)) console.log('       ' + line.slice(0, 220))
      }
    } catch (e) {
      bad++
      console.log(`FAIL ${version} ${e.message}`)
      fs.writeFileSync(path.join(out, 'error.txt'), String(e.stack))
    }
  }

  process.exit(bad ? 1 : 0)
}

main().catch(e => {
  console.error(e.message)
  process.exit(2)
})
