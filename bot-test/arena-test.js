'use strict'
/*
 * Arena save and restore against a real WorldEdit, on a throwaway flat world (see matrix.js, which installs WorldEdit for this
 * suite only). Blocks are checked on the server.
 */
const fs = require('node:fs')
const path = require('node:path')
const mineflayer = require('@wp2508/mineflayer')
const { TestServer, SERVER_JAR, BOT_VERSION } = require('./lib/server')

const HOST = '127.0.0.1'
const PORT = +(process.env.PD_PORT || 25591)
const SERVER_DIR = path.resolve(process.env.PD_SERVER_DIR || path.join(__dirname, '..', '..', 'portal-director-test-server'))

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const body = l => l.replace(/^\[[^\]]*\]: /, '')
const checks = []
let srv

function check (name, ok, detail = '') {
  checks.push({ name, ok: !!ok })
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${ok || !detail ? '' : '  (' + String(detail).replace(/\n/g, ' | ').slice(-300) + ')'}`)
}

async function until (cmd, regex, timeout = 60000) {
  const from = srv.lines.length
  srv.command(cmd)
  await srv.waitForLine(regex, timeout, from, `${regex} after "${cmd}"`)
  await sleep(300)
  return srv.lines.slice(from).map(body).join('\n')
}

const blockIs = async (x, y, z, type) => /Test passed/.test(await until(`execute if block ${x} ${y} ${z} minecraft:${type}`, /Test (passed|failed)/))

const markers = [[2, 100, 2, 'stone'], [3, 100, 2, 'glass'], [4, 101, 3, 'oak_stairs[facing=east]']]

async function markersAre (present) {
  for (const [x, y, z, type] of markers) {
    if (!await blockIs(x, y, z, present ? type : 'air')) return false
  }
  return true
}

async function start () {
  srv = new TestServer({ dir: SERVER_DIR, jar: SERVER_JAR, memory: '1500M' }).start()
  await srv.waitForLine(/Done \(/, 300000, 0, 'server start')
  await until('forceload add -16 -16 48 48', /Marked|No chunks|marked/)
  await sleep(3000)
}

async function main () {
  const properties = fs.readFileSync(path.join(SERVER_DIR, 'server.properties'), 'utf8')
  if (!properties.includes('server-ip=127.0.0.1') || !properties.includes('server-port=' + PORT)) {
    throw new Error('The test server must listen on 127.0.0.1:' + PORT)
  }

  await start()
  let out = await until('pd diagnostics', /Operations cut off/)
  check('arena restore is available with WorldEdit', /Arena restore: (?!no )/.test(out) && /WorldEdit/.test(out), out)

  srv.command('op Cam')
  const cam = mineflayer.createBot({ host: HOST, port: PORT, username: 'Cam', auth: 'offline', version: BOT_VERSION })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Cam did not spawn')), 60000)
    cam.once('spawn', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  await sleep(2000)

  cam.chat('/pd take save a1')
  await sleep(2500)
  check('a take is saved', /a1/.test(await until('pd take list', /a1|None yet/)))

  for (const [x, y, z, type] of markers) await until(`setblock ${x} ${y} ${z} ${type}`, /Changed the block|Could not set/)

  out = await until('pd take arena set a1 0 98 0 8 104 8', /Arena of a1|cannot/)
  check('the arena box is set', /Arena of a1: 567 blocks/.test(out), out)
  out = await until('pd take arena save a1', /Saved the|failed|needs/, 120000)
  check('the arena is saved', /Saved the 567 blocks/.test(out), out)

  await until('fill 0 98 0 8 104 8 air', /Successfully filled|No blocks/)
  out = await until('pd take arena restore a1', /confirm|failed/)
  check('restore asks to be confirmed and changes nothing yet', /confirm to do it/.test(out) && await markersAre(false), out)
  out = await until('pd take arena restore a1 confirm', /Restored the arena|failed/, 120000)
  check('restore puts the blocks back with their states', /Restored the arena/.test(out) && await markersAre(true), out)

  await until('pd create portal Inside 4 99 6 north world force', /Portal Inside built|Too close|would replace|[Uu]se \/pd/)
  await sleep(3000)
  out = await until('pd take arena restore a1 confirm', /stand inside|Restored|failed/)
  check('restore is refused while a portal stands inside', /stand inside the arena/.test(out), out)
  await until('pd clear', /Cleared:/, 120000)

  cam.end()
  await sleep(500)
  await srv.stop()
  await start()

  await until('fill 0 98 0 8 104 8 air', /Successfully filled|No blocks/)
  out = await until('pd take arena restore a1 confirm', /Restored the arena|failed|never saved/, 120000)
  check('the saved arena still restores after a restart', /Restored the arena/.test(out) && await markersAre(true), out)

  await srv.stop()
  const errors = srv.lines.filter(l => /(ERROR\]|Exception)/.test(l) && /portaldirector/i.test(l))
  check('no plugin errors in the console', errors.length === 0, errors.slice(0, 3).join(' | '))

  const failed = checks.filter(c => !c.ok).length
  console.log(`\n${checks.length - failed}/${checks.length} checks passed`)
  process.exit(failed ? 1 : 0)
}

main().catch(async e => {
  console.log('  FAIL  the suite crashed  (' + e.message + ')')
  console.error(e.stack)
  if (srv) await srv.stop().catch(() => {})
  process.exit(2)
})
